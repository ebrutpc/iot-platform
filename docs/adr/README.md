# Architecture decision records

Short records of decisions that shape the code: the context, the decision, and what it costs.
Format: [Michael Nygard's](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions).

| #                                                  | Decision                                                                              |
| -------------------------------------------------- | ------------------------------------------------------------------------------------- |
| [0001](0001-modular-monolith.md)                   | A modular monolith, with boundaries enforced in CI                                    |
| [0002](0002-choreography-over-orchestration.md)    | Choreography (events) between modules, no orchestrator                                |
| [0003](0003-outbox-only-for-control-events.md)     | Transactional outbox only for control events; natural idempotency instead of an inbox |
| [0004](0004-timescaledb-over-influxdb.md)          | TimescaleDB instead of InfluxDB                                                       |
| [0005](0005-application-level-tenant-isolation.md) | Tenant isolation in the application; row-level security later                         |
| [0006](0006-path-to-microservices.md)              | How a module becomes a service                                                        |
| [0007](0007-apache-pulsar.md)                      | Apache Pulsar as the event bus                                                        |
| [0008](0008-graphql-code-first.md)                 | GraphQL, code first, with schema ownership per module                                 |
