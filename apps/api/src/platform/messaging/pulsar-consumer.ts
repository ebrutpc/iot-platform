import {
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import type Pulsar from 'pulsar-client';
import { retryUntilStopped } from '../../shared/resilience/retry.js';

export interface PulsarConsumerOptions {
  /** Full topic name (persistent://tenant/namespace/topic). */
  readonly topic: string;
  readonly subscription: string;
  /** Where a message goes after `maxRedeliveries` failed redeliveries. */
  readonly deadLetterTopic: string;
  readonly maxRedeliveries: number;
  /** Delay before a negatively acknowledged message comes back. */
  readonly nackRedeliveryMs: number;
}

export type MessageHandler = (message: Pulsar.Message) => Promise<void>;

/** How long one receive() waits before the loop checks whether it should stop. */
const RECEIVE_TIMEOUT_MS = 500;

/**
 * Runs a Pulsar subscription: hands messages one at a time to `handler`,
 * acknowledges them when it succeeds and negatively acknowledges them when it
 * throws. Redelivery and the dead letter topic are Pulsar's own (configuration,
 * not code). Used by every module that consumes events; the handler is the
 * only module-specific part.
 *
 * Key_Shared: messages with the same key (e.g. a sensor id) go to the same
 * consumer in order, while several instances share the load.
 */
export class PulsarConsumer implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger: Logger;
  private readonly stopping = new AbortController();
  private consumer: Pulsar.Consumer | null = null;
  private loop: Promise<void> | null = null;
  private started: Promise<void> | null = null;

  constructor(
    private readonly client: Pulsar.Client,
    private readonly options: PulsarConsumerOptions,
    private readonly handler: MessageHandler,
  ) {
    this.logger = new Logger(`Consumer ${options.subscription}`);
  }

  /** Starts in the background: the API comes up even while Pulsar is unreachable. */
  onApplicationBootstrap(): void {
    this.started = this.start();
    this.started.catch((error: unknown) => {
      if (!this.stopping.signal.aborted) this.logger.error(`Consumer failed: ${String(error)}`);
    });
  }

  /** Resolves once subscribed (after onApplicationBootstrap). */
  whenStarted(): Promise<void> {
    return this.started ?? Promise.reject(new Error('consumer was not started'));
  }

  /** Runs before the shared Pulsar client closes (onApplicationShutdown). */
  async beforeApplicationShutdown(): Promise<void> {
    await this.stop();
  }

  /** Subscribes (retrying while Pulsar is unreachable), then consumes in the background. */
  async start(): Promise<void> {
    this.consumer = await retryUntilStopped(() => this.subscribe(), {
      delaysMs: [1_000, 2_000, 5_000, 10_000],
      signal: this.stopping.signal,
      onRetry: (error, attempt, delayMs) =>
        this.logger.warn(
          `Cannot subscribe to ${this.options.topic} (attempt ${attempt}, retrying in ${delayMs} ms): ${String(error)}`,
        ),
    });
    this.logger.log(`Consuming ${this.options.topic}`);
    this.loop = this.consume(this.consumer);
  }

  /** Lets the message in hand finish, then closes the consumer. */
  async stop(): Promise<void> {
    this.stopping.abort();
    await this.loop;
    await this.consumer?.close().catch(() => undefined);
    this.consumer = null;
  }

  private subscribe(): Promise<Pulsar.Consumer> {
    const { topic, subscription, deadLetterTopic, maxRedeliveries, nackRedeliveryMs } =
      this.options;
    return this.client.subscribe({
      topic,
      subscription,
      subscriptionType: 'KeyShared',
      subscriptionInitialPosition: 'Earliest',
      nAckRedeliverTimeoutMs: nackRedeliveryMs,
      deadLetterPolicy: {
        deadLetterTopic,
        maxRedeliverCount: maxRedeliveries,
        // Keeps dead letters retained until someone inspects them.
        initialSubscriptionName: `${subscription}-dlq`,
      },
    });
  }

  private async consume(consumer: Pulsar.Consumer): Promise<void> {
    while (!this.stopping.signal.aborted) {
      const message = await consumer.receive(RECEIVE_TIMEOUT_MS).catch(() => null);
      if (!message) continue; // timed out: check whether to stop, then wait again
      try {
        await this.handler(message);
        await consumer.acknowledge(message);
      } catch (error) {
        const delivery = message.getRedeliveryCount() + 1;
        const next =
          delivery > this.options.maxRedeliveries
            ? `moving it to ${this.options.deadLetterTopic}`
            : 'it will be redelivered';
        this.logger.warn(`Handling failed (delivery ${delivery}), ${next}: ${String(error)}`);
        consumer.negativeAcknowledge(message);
      }
    }
  }
}
