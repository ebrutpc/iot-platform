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
cp apps/api/.env.example apps/api/.env            # then set JWT_SECRET, BOOTSTRAP_ADMIN_PASSWORD and
                                                 # MQTT_PROVISIONER_PASSWORD (from infra/.env)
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
| MQTT ingestion, Pulsar, TimescaleDB telemetry, heartbeat, realtime, audit | next phases |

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

## Checks

| Command | What it does |
|---|---|
| `pnpm test` | Unit tests (Vitest): domain, use cases (in-memory adapters), architecture rules |
| `pnpm test:e2e` | Integration + E2E against a throw-away TimescaleDB (Testcontainers, needs Docker) |
| `pnpm lint` | ESLint (type-aware) |
| `pnpm lint:arch` | dependency-cruiser: module boundaries and layering |
| `pnpm typecheck` | TypeScript strict |

## Layout

```
apps/api/
  src/bootstrap/     composition root (which modules run in this process)
  src/platform/      transport concerns: GraphQL, auth guard, database client, health, throttling
  src/shared/        technical kernel, no business rules (errors, auth contract, pagination, config)
  src/modules/       business modules (identity, device, ingestion, telemetry, realtime, audit)
    <module>/domain          entities, value objects, policies (plain TypeScript)
    <module>/application     use cases and the ports they need
    <module>/infrastructure  adapters: Prisma repositories, hashing, token signing
    <module>/presentation    GraphQL types and resolvers
  prisma/            one schema file and one Postgres schema per module, SQL migrations
  architecture/      module-boundary rules + tests that prove they catch violations
infra/               docker compose, Mosquitto config, TLS setup
```

## License

MIT
