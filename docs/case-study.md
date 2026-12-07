# Case study: a multi-tenant sensor platform

_All code in this repository was written from scratch for this project. It contains no code or
data from any employer or client; the domain (temperature and humidity sensors) is generic._

## The problem

Companies install temperature and humidity sensors (cold rooms, warehouses, server rooms). The
platform has to:

- accept readings from many devices over MQTT, securely, and never lose or double-count one;
- keep each company's devices, users and data apart, with three roles (system admin, company
  admin, user) and per-device access for users;
- show readings live and as history, and know when a device goes silent;
- log what happens and who looks at the logs, and predict when people will look next;
- be observable, and be able to grow from one process into services without a rewrite.

## The shape of the solution

A **modular monolith** in NestJS ([ADR-0001](adr/0001-modular-monolith.md)): six modules with
hexagonal layers, talking through ports and Pulsar events; boundaries checked in CI.
Readings flow **MQTT → ingestion → Pulsar → TimescaleDB**, with the MQTT message acknowledged only
after Pulsar has it. Clients use one **GraphQL** API including subscriptions.

See [architecture.md](architecture.md) for diagrams and flows.

## Decisions and their trade-offs

**Exactly-once effect from at-least-once parts.** MQTT QoS 1 and Pulsar both redeliver. Instead of
deduplication tables, every consumer is idempotent by a natural key: readings by
`(device, measured_at)`, log entries by event id. The cost is a rule: two different readings in the
same second count as one. ([ADR-0003](adr/0003-outbox-only-for-control-events.md))

**An outbox where it pays, not everywhere.** Only the device module writes state _and_ publishes
an event (online/offline), so only it has an outbox. Ingestion has no database to be consistent
with; it relies on delayed MQTT acknowledgement. One generic outbox implementation, one user.

**Choreography, no orchestrator.** Flows are pipelines and notifications, with nothing to
compensate. A saga would be written for the first process that needs undoing, such as tenant
offboarding. ([ADR-0002](adr/0002-choreography-over-orchestration.md))

**TimescaleDB instead of InfluxDB.** The brief suggested InfluxDB. One PostgreSQL for relational
and time-series data means one system to operate, SQL for analytics, and idempotency as a primary
key. The storage sits behind a port if that ever changes. ([ADR-0004](adr/0004-timescaledb-over-influxdb.md))

**Connectivity without a job queue.** Heartbeats and MQTT last wills drive a small state machine
(UNKNOWN → ONLINE ↔ OFFLINE) with optimistic concurrency; a periodic sweep marks silent devices
offline with one atomic SQL statement, safe on any number of instances.

**Live updates without a shared pub/sub.** Every instance reads the event topics with a Pulsar
reader and pushes to its own WebSocket clients, filtered by access. Best effort by design: history
is in the database.

**Log analytics as pure functions.** Hourly histogram, weekday × hour heatmap and an EWMA forecast
of tomorrow's busy hours are pure functions over view timestamps, tested in isolation, with time
zones handled explicitly.

**Tracing across the broker.** The W3C trace context rides in MQTT 5 user properties and Pulsar
message properties, so a reading's trip from ingestion through Pulsar to the database is one trace.

## How it was built

In twelve phases, each test-first (red → green → refactor), from the inside out: domain unit
tests, use cases with in-memory adapters, contract tests that run against both in-memory and real
adapters, integration tests against real TimescaleDB, Pulsar and Mosquitto in Testcontainers, and
GraphQL end-to-end tests including subscriptions.

| Phase | Delivered                                                                                  |
| ----- | ------------------------------------------------------------------------------------------ |
| 0–1   | Scaffold on `@nestjs/platform-node`, GraphQL + graphql-ws spike, shared kernel             |
| 2     | Identity: tenants, users, roles, JWT with rotating refresh tokens, API keys                |
| 3     | Devices: registry, per-device broker credentials (Mosquitto Dynamic Security), permissions |
| 4     | Ingestion: MQTT → validation chain → Pulsar, invalid-message topic                         |
| 5     | Telemetry: Pulsar consumer with DLQ, hypertable, bucketed queries                          |
| 6     | Connectivity: heartbeats, last will, sweep, transactional outbox                           |
| 7     | Realtime: subscriptions with access control                                                |
| 8     | Audit: operational log, `viewed_logs` tracking, analytics and forecast                     |
| 9     | Observability: JSON logs, OpenTelemetry traces, Prometheus metrics, Grafana                |
| 10    | Device simulator, CI (GitHub Actions, GHCR image), documentation                           |
| 11    | React dashboard                                                                            |

## What is deliberately missing

- **Row-level security** as a second isolation layer ([ADR-0005](adr/0005-application-level-tenant-isolation.md)).
- **Federation**: the schema is split by module ownership, but there is one process, so no gateway
  ([ADR-0008](adr/0008-graphql-code-first.md)).
- **Global rate limits** across instances (Redis-backed throttler storage).
- **Continuous aggregates and retention policies**: added when data volume calls for them.
