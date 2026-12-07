import {
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { SpanKind } from '@opentelemetry/api';
import Pulsar from 'pulsar-client';
import { extractTraceContext, withSpan } from '../observability/tracing.js';
import { retryUntilStopped } from '../../shared/resilience/retry.js';
import type { MessageHandler } from './pulsar-consumer.js';

/**
 * Follows a topic from the moment it starts, on every instance (a Pulsar
 * Reader: no subscription, nothing acknowledged, nothing kept for it).
 *
 * For live fan-out, not processing: each API instance must see every event
 * for the clients connected to it, and a client only cares about what happens
 * while it is connected. A failing handler is logged and the message skipped;
 * what was missed is in the database (PulsarConsumer is the reliable path).
 *
 * Messages arrive through the reader's listener and are handled one after
 * the other, in order. (Not readNext(timeout): with pulsar-client 1.18 a
 * timed-out readNext crashes the process once the reader is closed and
 * garbage collected.)
 */
export class PulsarTailReader implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger: Logger;
  private readonly stopping = new AbortController();
  private reader: Pulsar.Reader | null = null;
  /** The chain of handler calls, so that messages are handled in order. */
  private handled: Promise<void> = Promise.resolve();
  private started: Promise<void> | null = null;

  constructor(
    private readonly client: Pulsar.Client,
    private readonly topic: string,
    private readonly handler: MessageHandler,
  ) {
    this.logger = new Logger(`Tail ${topic.split('/').pop()}`);
  }

  /** Starts in the background: the API comes up even while Pulsar is unreachable. */
  onApplicationBootstrap(): void {
    this.started = this.start();
    this.started.catch((error: unknown) => {
      if (!this.stopping.signal.aborted) this.logger.error(`Reader failed: ${String(error)}`);
    });
  }

  /** Resolves once reading (after onApplicationBootstrap). */
  whenStarted(): Promise<void> {
    return this.started ?? Promise.reject(new Error('reader was not started'));
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.stop();
  }

  async start(): Promise<void> {
    this.reader = await retryUntilStopped(
      () =>
        this.client.createReader({
          topic: this.topic,
          startMessageId: Pulsar.MessageId.latest(),
          listener: (message) => this.enqueue(message),
        }),
      {
        delaysMs: [1_000, 2_000, 5_000, 10_000],
        signal: this.stopping.signal,
        onRetry: (error, attempt, delayMs) =>
          this.logger.warn(
            `Cannot read ${this.topic} (attempt ${attempt}, retrying in ${delayMs} ms): ${String(error)}`,
          ),
      },
    );
  }

  async stop(): Promise<void> {
    this.stopping.abort();
    await this.reader?.close().catch(() => undefined);
    this.reader = null;
    await this.handled;
  }

  private enqueue(message: Pulsar.Message): void {
    if (this.stopping.signal.aborted) return;
    const topic = this.topic.split('/').pop()!;
    const traced = () =>
      withSpan(
        `relay ${topic}`,
        {
          kind: SpanKind.CONSUMER,
          parent: extractTraceContext({ ...message.getProperties() }),
          attributes: { 'messaging.system': 'pulsar', 'messaging.destination.name': topic },
        },
        () => this.handler(message),
      );
    this.handled = this.handled.then(() =>
      traced().catch((error: unknown) => this.logger.warn(`Skipped a message: ${String(error)}`)),
    );
  }
}
