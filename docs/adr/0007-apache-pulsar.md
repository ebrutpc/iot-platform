# 0007. Apache Pulsar as the event bus

Status: accepted

## Context

Readings arrive per device in order and must be stored once, survive consumer restarts, and
fan out to several consumers (storage, live updates, audit). Poison messages must not block a
device's stream.

## Decision

Apache Pulsar, using what it provides instead of writing it:

- **Key_Shared subscriptions** keyed by sensor (or device) id: consumers scale out while each
  device's messages stay in order.
- **Retry and dead letters by configuration:** a failing message is negatively acknowledged,
  redelivered with backoff, and moved to a dead letter topic after 5 attempts. There is no
  custom retry code.
- **Independent subscriptions** per consumer group (`telemetry-writer`, `audit-log`,
  `device-connectivity`), each with its own position; adding one does not affect the others.
- **Readers** for live updates: every API instance tails the topic from the latest message, so
  WebSocket clients on any instance get every event without a shared pub/sub.

## Consequences

- Pulsar (standalone in development) is heavier than Redis Streams or NATS. It earns its place
  with per-key ordering plus shared consumption, built-in DLQ and tiered storage.
- The Node client is a native binding (`pulsar-client`), so the image needs glibc. One client
  bug (a crash after closing a reader with a pending `readNext`) was worked around by using
  readers in listener mode.
