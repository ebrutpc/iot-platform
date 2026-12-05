import type { BeforeApplicationShutdown } from '@nestjs/common';
import type Pulsar from 'pulsar-client';
import { pulsarTopic } from './pulsar-topic.js';

export interface OutgoingEvent {
  /** Message key: Key_Shared consumers keep the order of messages with the same key. */
  readonly key: string;
  readonly event: { readonly eventId: string };
  /** When it happened (stored as the message's event time). */
  readonly eventTime: Date;
}

/**
 * Publishes JSON events to Pulsar, one producer per topic (created on first
 * use, recreated after a failure). `publish` resolves once the broker has
 * persisted the message.
 *
 * Batching is off: callers forward messages one at a time and wait for each,
 * so waiting for a batch would only add latency.
 */
export class PulsarPublisher implements BeforeApplicationShutdown {
  private readonly producers = new Map<string, Promise<Pulsar.Producer>>();

  constructor(
    private readonly client: Pulsar.Client,
    private readonly namespace: string,
  ) {}

  /** `topic` is the short name (e.g. telemetry.raw.v1); it is also the eventType property. */
  async publish(topic: string, { key, event, eventTime }: OutgoingEvent): Promise<void> {
    const producer = await this.producer(topic);
    await producer.send({
      data: Buffer.from(JSON.stringify(event)),
      partitionKey: key,
      eventTimestamp: eventTime.getTime(),
      properties: { eventId: event.eventId, eventType: topic },
    });
  }

  /** Closes producers (flushing pending sends) before the shared client goes away. */
  async beforeApplicationShutdown(): Promise<void> {
    const producers = [...this.producers.values()];
    this.producers.clear();
    await Promise.allSettled(producers.map(async (p) => (await p).close()));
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
