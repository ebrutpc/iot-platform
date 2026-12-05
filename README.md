# IoT Platform Backend

Multi-tenant IoT sensor platform: devices publish over **MQTT (TLS)**, readings flow through **Apache Pulsar** into **TimescaleDB**, and clients use a **GraphQL** API with live **subscriptions**.

Built with NestJS 12 on Node's native HTTP adapter (`@nestjs/platform-node`). The code is a **modular monolith**: modules talk only through public ports and events, and the rules for that are checked in CI, so a module can later become its own service.

> Work in progress. Built phase by phase with TDD; architecture docs and ADRs land in `docs/`.

## Quick start

Requirements: Node.js 22+, pnpm (`corepack enable pnpm`), Docker.

```bash
pnpm install

# Infrastructure: TimescaleDB, Redis, Mosquitto (TLS), Pulsar
./infra/mosquitto/setup.sh                       # once: dev CA, broker cert, broker clients (Dynamic Security)
docker compose -f infra/docker-compose.yml --env-file infra/.env up -d

# API
cp apps/api/.env.example apps/api/.env            # then set JWT_SECRET, BOOTSTRAP_ADMIN_PASSWORD,
                                                 # MQTT_PROVISIONER_PASSWORD and MQTT_INGESTION_PASSWORD
                                                 # (= MQTT_BACKEND_PASSWORD; both from infra/.env)
pnpm --filter @iot/api db:migrate                # apply database migrations
pnpm --filter @iot/api start:dev                 # http://localhost:3000/graphql
```

Sign in as the bootstrap admin and send the token with every request:

```graphql
mutation {
  login(input: { email: "admin@iot.local", password: "<BOOTSTRAP_ADMIN_PASSWORD>" }) {
    accessToken
    refreshToken
  }
}
```

In GraphiQL, put `{"Authorization": "Bearer <accessToken>"}` in the Headers tab. Machine
clients can use an API key instead (`createApiKey`, then the `x-api-key` header).

## What is implemented

| Area | Status |
|---|---|
| GraphQL API on `@nestjs/platform-node`, subscriptions over graphql-ws | done |
| Errors: business errors map to `extensions.code`, internals never leak | done |
| Identity: tenants, users, roles (SYSTEM_ADMIN / COMPANY_ADMIN / USER), tenant isolation | done |
| Auth: JWT access tokens (verified locally by every module), rotating refresh tokens with reuse detection, API keys | done |
| Rate limiting (stricter for login), query depth limit | done |
| Devices: registry, per-device MQTT credentials (Mosquitto Dynamic Security: a device may publish only to `t/<tenant>/d/<sensor>/#`), user → device access | done |
| Ingestion: MQTT (shared subscription) → validation → Pulsar `telemetry.raw.v1`; refused messages go to `telemetry.invalid.v1` with the reason; at-least-once (acknowledged on MQTT only after Pulsar stored the event) | done |
| Telemetry: Pulsar consumer (Key_Shared, nack → redelivery → dead letter topic) stores readings in a TimescaleDB hypertable, idempotently (primary key device + measurement time); `Device.readings(from, to, bucket)` raw or averaged per minute/hour/day | done |
| Connectivity: heartbeats and last will (`device.presence.v1`) drive ONLINE / OFFLINE per device; a sweep marks silent devices OFFLINE; changes are saved together with their `device.connectivity-changed.v1` event (transactional outbox, optimistic concurrency); `Device.connectivity` | done |
| Realtime: GraphQL subscriptions `telemetryReceived(deviceId)` and `deviceConnectivityChanged(deviceId?)` over graphql-ws; connection authenticated with the access token; only devices the user may see; every instance tails the event topics (Pulsar readers), so it scales out | done |
| Audit and log analytics, observability | next phases |

### Connecting a device

```graphql
mutation { registerDevice(input: { sensorId: "temp_sensor_01", name: "Cold room" }) { id } }
mutation { issueDeviceCredentials(deviceId: "<id>") { brokerUrl username password topics { telemetry } } }
```

The password is shown once. The device connects over TLS with that username and password and
publishes readings to its telemetry topic:

```bash
mosquitto_pub -h localhost -p 8883 --cafile infra/mosquitto/certs/ca.pem \
  -u temp_sensor_01 -P '<password>' -t 't/<tenantId>/d/temp_sensor_01/telemetry' \
  -m '{"sensor_id":"temp_sensor_01","timestamp":1733400000,"temperature":4.2,"humidity":61}'
```

`timestamp` is Unix time in seconds. Ingestion checks the topic, the device (known, active,
same tenant), the payload (JSON object, field types, plausible ranges, not in the future) and
that `sensor_id` matches the topic. Valid readings are published to Pulsar topic
`telemetry.raw.v1` (key: sensor id); everything else to `telemetry.invalid.v1` with a reason
such as `MALFORMED_JSON` or `OUT_OF_RANGE`. Event schemas: `apps/api/src/contracts/`.

Stored readings are part of the device:

```graphql
query {
  device(id: "<id>") {
    readings(from: "2026-12-05T00:00:00Z", to: "2026-12-06T00:00:00Z", bucket: HOUR) {
      time temperature humidity samples
    }
  }
}
```

A window is at most 31 days and returns at most 10,000 points (use a larger bucket otherwise).

### Connectivity

A device sends a heartbeat (any payload) to `t/<tenantId>/d/<sensor>/heartbeat` and registers
a last will on `.../status` with payload `offline` (plain or `{"status":"offline"}`), so the
broker reports a dropped connection at once. A device silent for `DEVICE_OFFLINE_AFTER_SECONDS`
(default 90; checked every `DEVICE_OFFLINE_SWEEP_SECONDS`, default 15) counts as offline.

```graphql
query { device(id: "<id>") { connectivity { status lastSeenAt changedAt } } }
```

Each real change (not every heartbeat) is published to `device.connectivity-changed.v1`
(key: device id) with its reason: `HEARTBEAT`, `DISCONNECTED` or `TIMEOUT`.

### Live updates

Subscriptions use graphql-ws on `ws://localhost:3000/graphql`. Browsers cannot set headers
on a WebSocket, so the access token goes in the connection parameters; a connection without
a valid token is closed with `4403 Forbidden`.

```ts
const client = createClient({
  url: 'ws://localhost:3000/graphql',
  connectionParams: { authorization: `Bearer ${accessToken}` },
});
```

```graphql
subscription { telemetryReceived(deviceId: "<id>") { measuredAt temperature humidity } }
subscription { deviceConnectivityChanged { deviceId status previousStatus reason } }
```

A device the user may not see answers `NOT_FOUND`. Without `deviceId`,
`deviceConnectivityChanged` streams every device the user may see. Live updates are best
effort (what happened while disconnected is in `readings` and `connectivity`). Access to a
device's readings is checked when subscribing; a user who loses access keeps the stream until
the connection is reopened.

## Checks

| Command | What it does |
|---|---|
| `pnpm test` | Unit tests (Vitest): domain, use cases (in-memory adapters), architecture rules |
| `pnpm test:e2e` | Integration + E2E against throw-away TimescaleDB, Pulsar and Mosquitto (Testcontainers, needs Docker) |
| `pnpm lint` | ESLint (type-aware) |
| `pnpm lint:arch` | dependency-cruiser: module boundaries and layering |
| `pnpm typecheck` | TypeScript strict |

## Layout

```
apps/api/
  src/bootstrap/     composition root (which modules run in this process)
  src/platform/      transport concerns: GraphQL, auth guard, database and Pulsar clients, health, throttling
  src/contracts/     versioned event schemas shared by producers and consumers (depends on nothing else)
  src/shared/        technical kernel, no business rules (errors, auth contract, pagination, config)
  src/modules/       business modules (identity, device, ingestion, telemetry, realtime, audit)
    <module>/domain          entities, value objects, policies (plain TypeScript); helpers of a
                             concept live next to it (e.g. refuse() in ingestion/domain/rejection.ts)
    <module>/application
      ports.ts               what the use cases need from the outside world
      use-cases/             one use case per file; use cases never import each other
      support/               logic shared by several use cases (access checks, token issuing)
    <module>/infrastructure  adapters: Prisma repositories, MQTT, Pulsar, hashing, token signing
    <module>/presentation    GraphQL types and resolvers
  prisma/            one schema file and one Postgres schema per module, SQL migrations
  architecture/      module-boundary rules + tests that prove they catch violations
infra/               docker compose, Mosquitto config, TLS setup
```

## License

MIT
