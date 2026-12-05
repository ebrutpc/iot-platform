#!/usr/bin/env bash
# One-time local setup for the MQTT broker:
#   1. a development CA and a server certificate for TLS (infra/mosquitto/certs)
#   2. random passwords for the fixed broker clients, written to infra/.env
#   3. the Dynamic Security configuration (clients, roles, ACLs) in the broker's
#      data volume
#
# Device clients are not created here: the API creates one per device when an
# admin calls the `issueDeviceCredentials` mutation.
#
# Idempotent: existing certificates, passwords and configuration are kept.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
infra="$(dirname "$here")"
certs="$here/certs"
env_file="$infra/.env"
image="eclipse-mosquitto:2.0.23"
volume="iot-platform-mosquitto-data" # must match docker-compose.yml

mkdir -p "$certs"

# --- 1. TLS ---------------------------------------------------------------
if [[ ! -f "$certs/ca.pem" ]]; then
  echo "Creating development CA"
  openssl req -x509 -newkey rsa:4096 -sha256 -days 3650 -nodes \
    -keyout "$certs/ca.key" -out "$certs/ca.pem" \
    -subj "/CN=IoT Platform Dev CA" >/dev/null 2>&1
fi

if [[ ! -f "$certs/server.pem" ]]; then
  echo "Creating broker certificate (localhost, mosquitto)"
  openssl req -newkey rsa:2048 -nodes -sha256 \
    -keyout "$certs/server.key" -out "$certs/server.csr" \
    -subj "/CN=mosquitto" >/dev/null 2>&1
  openssl x509 -req -sha256 -days 825 \
    -in "$certs/server.csr" -CA "$certs/ca.pem" -CAkey "$certs/ca.key" -CAcreateserial \
    -out "$certs/server.pem" \
    -extfile <(printf "subjectAltName=DNS:localhost,DNS:mosquitto,IP:127.0.0.1") >/dev/null 2>&1
fi
# The broker runs as uid 1883 inside the container and must read its key
# (development setup; production mounts the key from a secret store).
chmod 644 "$certs/server.key" "$certs/server.pem" "$certs/ca.pem"
# The CA key is only needed to sign certificates, never by the broker.
chmod 600 "$certs/ca.key"

# --- 2. Passwords ---------------------------------------------------------
touch "$env_file"
ensure_secret() {
  local name="$1"
  if ! grep -q "^${name}=." "$env_file"; then
    sed -i.bak "/^${name}=/d" "$env_file" && rm -f "$env_file.bak"
    echo "${name}=$(openssl rand -hex 24)" >>"$env_file"
  fi
}
ensure_secret MQTT_PROVISIONER_PASSWORD
ensure_secret MQTT_BACKEND_PASSWORD
ensure_secret MQTT_HEALTHCHECK_PASSWORD

# shellcheck disable=SC1090
source "$env_file"

# --- 3. Dynamic Security --------------------------------------------------
# Runs a throw-away broker on the data volume, creates the fixed clients and
# roles through the plugin's own admin commands, then stops it.
echo "Configuring broker clients (Dynamic Security)"
docker volume create "$volume" >/dev/null
docker run --rm -i -v "$volume:/mosquitto/data" \
  -e PROVISIONER_PW="$MQTT_PROVISIONER_PASSWORD" \
  -e BACKEND_PW="$MQTT_BACKEND_PASSWORD" \
  -e HEALTHCHECK_PW="$MQTT_HEALTHCHECK_PASSWORD" \
  "$image" sh -s <<'IN_CONTAINER'
set -eu
file=/mosquitto/data/dynamic-security.json
if [ -f "$file" ]; then
  echo "  already configured"
  exit 0
fi

mosquitto_ctrl dynsec init "$file" iot-provisioner "$PROVISIONER_PW" >/dev/null
chown 1883:1883 "$file"
cat >/tmp/setup.conf <<CONF
per_listener_settings false
allow_anonymous false
plugin /usr/lib/mosquitto_dynamic_security.so
plugin_opt_config_file $file
listener 1884 127.0.0.1
CONF
mosquitto -c /tmp/setup.conf -d
sleep 1

# Loopback inside this throw-away container, hence no TLS. Output is shown only on failure.
ctrl() {
  out=$(mosquitto_ctrl -h 127.0.0.1 -p 1884 -u iot-provisioner -P "$PROVISIONER_PW" dynsec "$@" 2>&1) ||
    { echo "$out" >&2; return 1; }
}
ctrl createRole ingestion
# Shared subscription only ($share/ingestion/...): instances split the stream, and the
# backend cannot accidentally run a second, non-shared copy of the pipeline.
ctrl addRoleACL ingestion subscribePattern '$share/ingestion/t/#' allow
ctrl createClient iot-backend -p "$BACKEND_PW"
ctrl addClientRole iot-backend ingestion
ctrl createRole healthcheck
ctrl addRoleACL healthcheck subscribePattern '$SYS/#' allow
ctrl createClient healthcheck -p "$HEALTHCHECK_PW"
ctrl addClientRole healthcheck healthcheck

pkill mosquitto
sleep 1
chown 1883:1883 "$file"
chmod 600 "$file"
echo "  clients created: iot-provisioner, iot-backend, healthcheck"
IN_CONTAINER

echo "Done. CA for clients: infra/mosquitto/certs/ca.pem, secrets: infra/.env"
