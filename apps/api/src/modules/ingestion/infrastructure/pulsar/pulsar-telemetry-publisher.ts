import type { BeforeApplicationShutdown } from '@nestjs/common';
import type Pulsar from 'pulsar-client';
import {
  TELEMETRY_INVALID_V1,
  TELEMETRY_RAW_V1,
  type TelemetryReceivedV1,
  type TelemetryRejectedV1,
} from '../../../../contracts/telemetry.v1.js';
import { pulsarTopic } from '../../../../platform/messaging/pulsar.module.js';
import type { TelemetryEventPublisher } from '../../application/ports.js';

/**
 * Publishes ingestion's events to Pulsar. `send` resolves once the broker has
 * persisted the message, which is what allows acknowledging it on MQTT.
 *
 * Batching is off: messages are forwarded one at a time (the MQTT side is
 * sequential per connection), so waiting for a batch would only add latency.
 */
export class PulsarTelemetryPublisher
  implements TelemetryEventPublisher, BeforeApplicationShutdown
{
  private readonly producers = new Map<string, Promise<Pulsar.Producer>>();

  constructor(
    private readonly client: Pulsar.Client,
    private readonly namespace: string,
  ) {}

  publishReceived(event: TelemetryReceivedV1): Promise<void> {
    return this.send(TELEMETRY_RAW_V1, event.sensorId, event, Date.parse(event.measuredAt));
  }

  publishRejected(event: TelemetryRejectedV1): Promise<void> {
    return this.send(TELEMETRY_INVALID_V1, event.topic, event, Date.parse(event.receivedAt));
  }

  /** Closes producers (flushing pending sends) before the shared client goes away. */
  async beforeApplicationShutdown(): Promise<void> {
    const producers = [...this.producers.values()];
    this.producers.clear();
    await Promise.allSettled(producers.map(async (p) => (await p).close()));
  }

  private async send(
    topic: string,
    key: string,
    event: { eventId: string },
    eventTimestamp: number,
  ): Promise<void> {
    const producer = await this.producer(topic);
    await producer.send({
      data: Buffer.from(JSON.stringify(event)),
      partitionKey: key,
      eventTimestamp,
      properties: { eventId: event.eventId, eventType: topic },
    });
  }

  private producer(topic: string): Promise<Pulsar.Producer> {
    let producer = this.producers.get(topic);
    if (!producer) {
      producer = this.client.createProducer({
        topic: pulsarTopic(this.namespace, topic),
        sendTimeoutMs: 10_000,
        batchingEnabled: false,
        blockIfQueueFull: true,
      });
      // Not cached when creation fails, so the next message tries again.
      producer.catch(() => this.producers.delete(topic));
      this.producers.set(topic, producer);
    }
    return producer;
  }
}
