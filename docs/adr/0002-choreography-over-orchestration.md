# 0002. Choreography between modules, no orchestrator

Status: accepted

## Context

Work crosses modules in two shapes:

1. **A pipeline**: a reading goes MQTT → ingestion → Pulsar → telemetry (store) and realtime (push).
2. **A fan-out notification**: a device goes offline → realtime pushes it, audit logs it.

Neither is a business transaction across modules that has to be undone when a later step
fails. Orchestration earns its keep with central state, compensation and timeouts for such
transactions. Here it would add a coordinator that every flow depends on, and nothing to
coordinate.

## Decision

Modules react to events (choreography). A producer publishes a fact to a versioned topic
(`telemetry.raw.v1`, `device.connectivity-changed.v1`, ...) and does not know its consumers.
Adding a consumer (audit was added after realtime) changes no producer.

Questions that need an answer now are not events: they go through a synchronous port owned
by the asking module (e.g. ingestion's `DeviceDirectory`).

## Consequences

- No coordinator to run, scale or keep available; topics stay the same when modules split.
- The end-to-end flow is not written in one place. It is documented in
  [architecture.md](../architecture.md) and visible as one trace in Tempo.
- **When to revisit:** a process that spans services and must be undone on failure, e.g.
  tenant offboarding (deactivate devices → revoke broker credentials → archive data). That
  process alone would get a small orchestrator (a saga with explicit steps and compensations).
