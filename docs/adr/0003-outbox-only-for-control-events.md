# 0003. Transactional outbox only for control events; natural idempotency instead of an inbox

Status: accepted

## Context

**Dual write.** When the device module marks a device OFFLINE it must also publish
`device.connectivity-changed.v1`. If the database commit succeeds and the publish fails (or the
other way round), realtime and audit are wrong for good.

**At-least-once delivery.** Pulsar redelivers a message that was not acknowledged, so every
consumer sees duplicates sooner or later.

## Decision

**Outbox where there is a dual write, and only there.** The device module writes the state
change and the event into `device.outbox` in the same transaction. A relay publishes pending
rows in order and deletes them; it holds a transaction-scoped advisory lock, so a second
instance waits instead of publishing out of order, and it stops at the first failure so order
is kept across retries.

The other producers have no dual write:

- **Ingestion** stores nothing. It acknowledges the MQTT message only after Pulsar has stored
  the event (mqtt.js `customHandleAcks`); if publishing fails, the broker redelivers (QoS 1).
- **Telemetry, realtime and audit** produce no events.

**No inbox table.** Each consumer is idempotent by a natural key, which costs nothing extra on
the hot path:

| Consumer          | Idempotency                                                                     |
| ----------------- | ------------------------------------------------------------------------------- |
| telemetry         | primary key `(device_id, measured_at)` + `ON CONFLICT DO NOTHING`               |
| device (presence) | heartbeats are idempotent; state changes use optimistic concurrency (`version`) |
| audit             | `event_id` unique                                                               |
| realtime          | a repeated push is harmless (live view is best effort)                          |

## Consequences

- One generic outbox (`platform/messaging/outbox`) instead of one per module.
- A reading sent twice with the same timestamp is stored once. Two different readings with the
  same device and second are treated as the same reading (acceptable for this sensor class).
- The relay adds up to one polling interval of latency to control events (seconds).
