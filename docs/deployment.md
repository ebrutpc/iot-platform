# Deployment

The API ships as one Docker image (`apps/api/Dockerfile`), published by CI to
`ghcr.io/<owner>/<repo>/api` on every push to `main` (tags: commit sha and `latest`).

## What it needs

| Dependency                                   | Notes                                                                                                |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| PostgreSQL 16+ with TimescaleDB              | one database; migrations create a schema per module                                                  |
| Apache Pulsar                                | topics are created on first use (standalone is fine for small installs)                              |
| Mosquitto 2 with the Dynamic Security plugin | TLS listener for devices; the API manages device users through `$CONTROL` with a provisioner account |
| OTLP collector (optional)                    | traces; anything that accepts OTLP/HTTP                                                              |

## Configuration

Environment variables, validated at startup (the process exits with a list of problems if any
is wrong). See [`apps/api/.env.example`](../apps/api/.env.example) for all of them.

| Variable                                                        | Required                               | Default                |
| --------------------------------------------------------------- | -------------------------------------- | ---------------------- |
| `DATABASE_URL`                                                  | yes                                    |                        |
| `JWT_SECRET`                                                    | yes, ≥ 32 characters                   |                        |
| `MQTT_URL`, `MQTT_CA_FILE`                                      | yes                                    |                        |
| `MQTT_PROVISIONER_USERNAME` / `_PASSWORD`                       | yes                                    | `iot-provisioner`      |
| `MQTT_INGESTION_USERNAME` / `_PASSWORD` / `_CLIENT_ID`          | yes                                    | `iot-backend`          |
| `MQTT_PUBLIC_URL`                                               | address handed to devices              | `MQTT_URL`             |
| `PULSAR_URL`, `PULSAR_NAMESPACE`                                | yes                                    | `public/default`       |
| `BOOTSTRAP_ADMIN_EMAIL` / `_PASSWORD`                           | first system admin, created if missing |                        |
| `JWT_ACCESS_TTL_SECONDS`, `REFRESH_TOKEN_TTL_DAYS`              |                                        | 900, 30                |
| `THROTTLE_TTL_MS`, `THROTTLE_LIMIT`, `LOGIN_THROTTLE_LIMIT`     |                                        | 60000, 100, 5          |
| `DEVICE_OFFLINE_AFTER_SECONDS`, `DEVICE_OFFLINE_SWEEP_SECONDS`  |                                        | 90, 15                 |
| `LOG_LEVEL`, `OTEL_SERVICE_NAME`, `OTEL_EXPORTER_OTLP_ENDPOINT` |                                        | `info`, `iot-api`, off |

`NODE_ENV=production` (the image default) turns off GraphiQL and introspection.

## Running

```bash
# 1. migrations (same image, before starting new versions)
docker run --rm --env-file api.env ghcr.io/<owner>/<repo>/api node_modules/.bin/prisma migrate deploy

# 2. the API
docker run -d --env-file api.env -v /path/to/ca.pem:/certs/ca.pem:ro -p 3000:3000 \
  ghcr.io/<owner>/<repo>/api
```

The image runs as the unprivileged `node` user and has a health check on `GET /health`. Logs are
JSON lines on stdout. Shutdown on SIGTERM is graceful: consumers stop, periodic jobs finish their current run,
spans are flushed.

The broker certificate must be valid for the host name in `MQTT_URL` (the development CA in
`infra/mosquitto` issues one for `localhost` and `mosquitto`).

## Several instances

Ingestion (shared MQTT subscription), Pulsar consumers (Key_Shared), live updates (each instance
reads the topics), the offline sweep and the outbox relay are all safe to run on several
instances. Rate limits are kept per instance; for a strict global limit, back the throttler with
Redis. See [architecture.md](architecture.md#scaling-out).

## Production checklist

- Real certificates for the broker; devices verify them.
- Secrets (`JWT_SECRET`, broker passwords, database URL) from a secret store, not files in the image.
- TimescaleDB compression and retention on `telemetry.readings` (e.g. compress after 7 days,
  drop after a year), sized to the number of devices.
- Pulsar retention for the event topics and alerts on dead letter topics (`*-DLQ`).
- Alerts on `iot_ingested_messages_total{outcome="rejected"}` rate, `iot_outbox_pending`, and
  consumer nack rates (`iot_messages_processed_total{outcome="nack"}`).
