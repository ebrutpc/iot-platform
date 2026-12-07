# Architecture

How the platform is put together, how its parts talk, and why. Decisions are recorded in
[adr/](adr/README.md).

## System context

```mermaid
flowchart LR
  sensor["Sensors<br/>(temperature, humidity)"]
  user["Users<br/>(system admin, company admin, user)"]
  dashboard["Dashboard<br/>(React)"]
  subgraph platform["IoT platform"]
    broker["Mosquitto<br/>MQTT over TLS"]
    api["API<br/>NestJS modular monolith"]
    pulsar["Apache Pulsar"]
    db[("PostgreSQL + TimescaleDB")]
  end
  obs["OpenTelemetry Collector → Tempo<br/>Prometheus → Grafana"]

  sensor -- "telemetry, heartbeat, last will" --> broker
  broker -- "shared subscription" --> api
  api <-- "events" --> pulsar
  api <--> db
  user --> dashboard
  dashboard -- "GraphQL queries, mutations<br/>subscriptions (graphql-ws)" --> api
  api -- "traces (OTLP), /metrics" --> obs
  api -- "provisions device credentials<br/>(Dynamic Security)" --> broker
```

## Modules

```mermaid
flowchart TB
  subgraph api["apps/api"]
    identity["identity<br/>tenants, users, roles, tokens, API keys"]
    device["device<br/>registry, credentials, permissions, connectivity"]
    ingestion["ingestion<br/>MQTT → validate → Pulsar"]
    telemetry["telemetry<br/>Pulsar → hypertable, readings query"]
    realtime["realtime<br/>GraphQL subscriptions"]
    audit["audit<br/>operational log, log-view analytics"]
  end

  ingestion -. "DeviceDirectory (port)" .-> device
  realtime -. "DeviceAccess (port)" .-> device
  telemetry -. "DeviceAccess (port)" .-> device
  audit -. "permitted devices (port)" .-> device
```

Dotted arrows are synchronous ports owned by the asking module, backed today by the device
module's facade (`modules/device/index.ts`). Everything else crosses modules as events.
Every module checks access tokens itself (shared secret), so none depends on identity at runtime.

Inside each module:

| Layer             | Contains                                              | May depend on                 |
| ----------------- | ----------------------------------------------------- | ----------------------------- |
| `domain/`         | entities, value objects, policies, pure functions     | nothing (no Nest, no Prisma)  |
| `application/`    | one use case per file, `ports.ts`, `support/` helpers | domain, ports                 |
| `infrastructure/` | Prisma repositories, MQTT/Pulsar adapters, crypto     | application, domain, platform |
| `presentation/`   | GraphQL types and resolvers                           | application                   |

`pnpm lint:arch` (dependency-cruiser) enforces this and the module boundaries.

## Events

| Topic                            | Producer        | Consumers (subscription)                          | Key       | Delivery                                          |
| -------------------------------- | --------------- | ------------------------------------------------- | --------- | ------------------------------------------------- |
| `telemetry.raw.v1`               | ingestion       | telemetry (`telemetry-writer`), realtime (reader) | sensor id | at least once; Key_Shared keeps per-device order  |
| `telemetry.invalid.v1`           | ingestion       | audit (`audit-log`)                               | sensor id | quarantine with reason, for inspection and replay |
| `device.presence.v1`             | ingestion       | device (`device-connectivity`)                    | sensor id | heartbeat or disconnect                           |
| `device.connectivity-changed.v1` | device (outbox) | realtime (reader), audit (`audit-log`)            | device id | only real changes, in order                       |

Schemas are zod objects in `apps/api/src/contracts/`, versioned in the topic name. Failed
messages are redelivered with backoff and moved to `<topic>-<subscription>-DLQ` after 5 attempts.

## Flows

### A reading, from sensor to screen

```mermaid
sequenceDiagram
  autonumber
  participant S as Sensor
  participant M as Mosquitto
  participant I as ingestion
  participant P as Pulsar
  participant T as telemetry
  participant R as realtime
  participant D as Dashboard
  S->>M: PUBLISH t/{tenant}/d/{sensor}/telemetry (QoS 1)
  M->>I: deliver ($share/ingestion/t/#)
  I->>I: parse topic, resolve device, validate payload
  I->>P: send telemetry.raw.v1 (traceparent in properties)
  P-->>I: stored
  I-->>M: PUBACK (only now)
  P->>T: deliver (Key_Shared)
  T->>T: INSERT … ON CONFLICT DO NOTHING
  T-->>P: ack
  P->>R: reader receives
  R->>D: telemetryReceived (graphql-ws), if the user may see the device
```

If publishing to Pulsar fails, step 6 never happens and the broker redelivers. If storing fails,
telemetry nacks and Pulsar redelivers (dead letter after 5 attempts). A duplicate is ignored by the
primary key. Invalid messages go to `telemetry.invalid.v1` with a reason and are still acknowledged.

### A device goes offline

```mermaid
sequenceDiagram
  autonumber
  participant S as Sensor
  participant M as Mosquitto
  participant I as ingestion
  participant P as Pulsar
  participant Dv as device
  participant DB as Postgres
  participant R as realtime / audit
  alt connection drops
    M->>I: last will "offline" on …/status
    I->>P: device.presence.v1 (DISCONNECTED)
    P->>Dv: deliver
  else device goes silent
    Dv->>Dv: sweep: last seen > timeout
  end
  Dv->>DB: BEGIN; update connectivity (version check); insert outbox row; COMMIT
  Dv->>DB: relay: read outbox in order (advisory lock)
  Dv->>P: device.connectivity-changed.v1
  Dv->>DB: delete published rows
  P->>R: push to subscribers / write log entry (idempotent by event id)
```

## Data

One PostgreSQL database, one schema per module, no foreign keys or joins across schemas.

| Schema      | Tables                                                                          |
| ----------- | ------------------------------------------------------------------------------- |
| `identity`  | `tenants`, `users`, `refresh_tokens`, `api_keys`                                |
| `device`    | `devices`, `device_permissions`, `connectivity`, `outbox`                       |
| `telemetry` | `readings` (hypertable, PK `device_id, measured_at`)                            |
| `audit`     | `logs` (one entry per source event id), `user_activity` (`viewed_logs` records) |

## Security

- **Devices:** TLS only, no anonymous access. Each device has its own broker user and may publish
  only to `t/<tenant>/d/<sensor>/#` (Mosquitto Dynamic Security ACLs managed by the API). The
  password is shown once and stored only by the broker.
- **Users:** short-lived JWT access tokens, rotating refresh tokens with reuse detection
  (a reused token revokes the whole family), argon2id password hashes, API keys stored as hashes.
- **Isolation:** tenant id from the token; tenant-scoped repository methods; access policies in
  the domain ([ADR-0005](adr/0005-application-level-tenant-isolation.md)).
- **API:** depth limit, rate limits (stricter on login), introspection off in production,
  internal errors never sent to clients, secrets redacted from logs.

## Observability

- **Logs:** JSON lines (pino) with `trace_id` and `span_id`, so a log line links to its trace.
- **Traces:** OpenTelemetry. The W3C `traceparent` travels in MQTT 5 user properties and Pulsar
  message properties, so one trace covers `ingest telemetry` → `publish telemetry.raw.v1` →
  `process telemetry.raw.v1` → database queries. Database queries outside any trace (periodic
  jobs) are not recorded, so they do not bury real traces.
- **Metrics:** `GET /metrics` (Prometheus): ingested messages by outcome and reason, consumed
  messages by subscription and outcome, processing time, devices online, outbox backlog, Node.js
  runtime metrics.
- **Local stack:** `docker compose --profile observability` starts the collector, Tempo,
  Prometheus and Grafana with a provisioned dashboard.

## Scaling out

| Concern                     | Today                           | With several instances                                   |
| --------------------------- | ------------------------------- | -------------------------------------------------------- |
| MQTT ingestion              | shared subscription             | instances share the load automatically                   |
| Pulsar consumers            | Key_Shared                      | instances share the load, per-device order kept          |
| Live updates                | every instance reads the topics | works as is (no shared pub/sub needed)                   |
| Offline sweep, outbox relay | atomic SQL, advisory lock       | safe to run everywhere                                   |
| Rate limits                 | in memory, per instance         | move throttler storage to Redis (provisioned in compose) |
