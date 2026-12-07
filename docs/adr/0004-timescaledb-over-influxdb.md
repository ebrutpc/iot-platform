# 0004. TimescaleDB instead of InfluxDB

Status: accepted (deviation from the case brief)

## Context

The brief suggests InfluxDB for readings. The platform also needs relational data (tenants,
users, devices, permissions, the outbox, audit records) with transactions and constraints.

## Decision

PostgreSQL with the TimescaleDB extension for everything. Readings live in a hypertable
(`telemetry.readings`, chunked by time); queries use `time_bucket` for minute/hour/day averages.

Reasons:

- **One database to run, back up and secure.** InfluxDB would be a second stateful system next
  to a Postgres that is needed anyway.
- **Idempotency is a primary key.** `ON CONFLICT DO NOTHING` on `(device_id, measured_at)`
  makes redelivery harmless; InfluxDB overwrites points with the same series and timestamp,
  which is idempotent too but silently replaces differing values.
- **SQL and Prisma** for everything, migrations included; analytics such as the log-view
  heatmap are plain SQL.
- Compression, retention policies and continuous aggregates are available when volume needs them.

## Consequences

- Telemetry reads and writes go through `TelemetryWriter` / `TelemetryReader` ports, so an
  InfluxDB adapter could be added without touching use cases.
- Very high write volumes (hundreds of thousands of points per second) would need tuning or a
  dedicated store; this platform is far below that.
