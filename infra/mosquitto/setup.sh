#!/usr/bin/env bash
# One-time local setup for the MQTT broker:
#   1. a development CA and a server certificate for TLS (infra/mosquitto/certs)
#   2. broker users (iot-backend, healthcheck) with random passwords, written to
#      infra/.env (read by docker compose) and hashed into config/passwd
#
# Device users are not created here: devices get their credentials through the
# `issueDeviceCredentials` mutation (phase 3).
#
# Idempotent: existing certificates and passwords are kept.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
infra="$(dirname "$here")"
certs="$here/certs"
env_file="$infra/.env"
passwd_file="$here/config/passwd"
image="eclipse-mosquitto:2.0.23"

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

# --- 2. Users -------------------------------------------------------------
touch "$env_file"
ensure_secret() {
  local name="$1"
  if ! grep -q "^${name}=" "$env_file"; then
    echo "${name}=$(openssl rand -hex 24)" >>"$env_file"
  fi
}
ensure_secret MQTT_BACKEND_PASSWORD
ensure_secret MQTT_HEALTHCHECK_PASSWORD

# shellcheck disable=SC1090
source "$env_file"

echo "Writing broker password file"
: >"$passwd_file"
docker run --rm -v "$here/config:/work" "$image" sh -c "
  mosquitto_passwd -b /work/passwd iot-backend '$MQTT_BACKEND_PASSWORD' &&
  mosquitto_passwd -b /work/passwd healthcheck '$MQTT_HEALTHCHECK_PASSWORD' &&
  chown 1883:1883 /work/passwd && chmod 0700 /work/passwd
" >/dev/null 2>&1

echo "Done. CA for clients: infra/mosquitto/certs/ca.pem, secrets: infra/.env"
