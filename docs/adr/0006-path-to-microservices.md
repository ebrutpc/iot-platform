# 0006. How a module becomes a service

Status: accepted

## Context

[0001](0001-modular-monolith.md) keeps one deployable for now. Ingestion is the first
candidate to split off: it scales with message volume, holds no data, and is the only MQTT
entry point.

## Decision

The code is arranged so that extraction changes wiring, not use cases:

1. **Run the same image with a role.** The composition root (`src/bootstrap`) chooses which
   modules a process loads; `APP_ROLE=ingestion` would load only ingestion. Several ingestion
   instances already share the MQTT load (shared subscription `$share/ingestion/...`).
2. **Swap in-process adapters for remote ones.** Ingestion asks `DeviceDirectory` which device
   a sensor is. Today that port is backed by the device module's facade; after the split, by an
   HTTP/gRPC client with a short cache. The port, owned by ingestion, does not change.
3. **Topics stay.** Event contracts are versioned (`src/contracts`, zod schemas) and already the
   only coupling between producers and consumers.
4. **Data moves last.** Each module owns a Postgres schema with no cross-schema joins, so moving
   a schema to its own database is a data migration, not a redesign.
5. **GraphQL** becomes a federated graph: each module's types and `@ResolveField`s map to a
   subgraph (see [0008](0008-graphql-code-first.md)).

## Consequences

- The cost of the split is paid when there is a reason (load, team ownership), not up front.
- Until then, the discipline is enforced by `lint:arch`, not by the network.
