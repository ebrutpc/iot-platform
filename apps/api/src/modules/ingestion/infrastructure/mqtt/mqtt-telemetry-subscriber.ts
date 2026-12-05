import { Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import mqtt, { type MqttClient } from 'mqtt';
import type { InboundMessage } from '../../application/ports.js';
import type { IngestionOutcome } from '../../application/use-cases/ingest-telemetry.js';
import { retryUntilStopped } from '../../../../shared/resilience/retry.js';

/**
 * Shared subscription: every ingestion instance joins the group "ingestion"
 * and the broker hands each message to one of them (horizontal scaling).
 */
export const TELEMETRY_SUBSCRIPTION = '$share/ingestion/t/+/d/+/telemetry';

export interface MqttSubscriberOptions {
  readonly url: string;
  readonly username: string;
  readonly password: string;
  /** Must be stable per instance: the broker resumes the session by client id. */
  readonly clientId: string;
  /**
   * How long the broker keeps the session (unacknowledged and queued messages)
   * of a disconnected instance. Note: Mosquitto keeps routing a share of the
   * shared subscription to an offline session until it expires.
   */
  readonly sessionExpirySeconds: number;
  readonly ca?: Buffer;
  readonly retryDelaysMs?: readonly [number, ...number[]];
}

export interface TelemetryIngestion {
  execute(message: InboundMessage): Promise<IngestionOutcome>;
}

/**
 * MQTT entry point of the platform. Receives device telemetry (QoS 1) and
 * acknowledges a message only after ingestion has forwarded it to the event
 * bus. Until then the broker keeps it, also across restarts (persistent
 * session), so a crash or a Pulsar outage delays data but does not lose it.
 *
 * mqtt.js handles the messages of a connection one at a time while an
 * acknowledgement is pending; a slow or failing event bus therefore slows
 * intake down (backpressure) instead of piling messages up in memory.
 */
export class MqttTelemetrySubscriber implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('Ingestion');
  private readonly stopping = new AbortController();
  private client: MqttClient | null = null;
  private subscribed: Promise<void> | null = null;

  constructor(
    private readonly options: MqttSubscriberOptions,
    private readonly ingestion: TelemetryIngestion,
  ) {}

  /** Connects in the background: the API starts even when the broker is not reachable yet. */
  onApplicationBootstrap(): void {
    this.subscribed = this.start();
    this.subscribed.catch((error: unknown) =>
      this.logger.error(`MQTT subscription failed: ${String(error)}`),
    );
  }

  /** Resolves once the background subscription (onApplicationBootstrap) is in place. */
  whenSubscribed(): Promise<void> {
    return this.subscribed ?? Promise.reject(new Error('subscriber was not started'));
  }

  async onModuleDestroy(): Promise<void> {
    await this.stop();
  }

  /** Resolves once subscribed; keeps reconnecting on its own after that. */
  start(): Promise<void> {
    const client = mqtt.connect(this.options.url, {
      clientId: this.options.clientId,
      username: this.options.username,
      password: this.options.password,
      ...(this.options.ca && { ca: this.options.ca }),
      protocolVersion: 5,
      clean: false,
      properties: { sessionExpiryInterval: this.options.sessionExpirySeconds },
      reconnectPeriod: 2_000,
      connectTimeout: 10_000,
      resubscribe: false,
      customHandleAcks: (topic, payload, _packet, ack) => {
        this.handle({ topic, payload }).then(
          () => ack(0),
          // Stopped while retrying: leave it unacknowledged, the broker keeps it.
          () => undefined,
        );
      },
    });
    this.client = client;

    client.on('error', (error) => this.logger.warn(`MQTT: ${error.message}`));
    return new Promise((resolve, reject) => {
      client.on('connect', () => {
        client.subscribe(TELEMETRY_SUBSCRIPTION, { qos: 1 }, (error, granted) => {
          const refused = granted?.find((g) => g.qos > 1);
          if (error || refused) {
            const reason = error?.message ?? `subscription refused (reason ${refused?.qos})`;
            this.logger.error(`MQTT: ${reason}`);
            reject(new Error(reason));
            return;
          }
          this.logger.log(`Subscribed to ${TELEMETRY_SUBSCRIPTION}`);
          resolve();
        });
      });
    });
  }

  async stop(): Promise<void> {
    this.stopping.abort();
    // Forced: pending acknowledgements are not sent; those messages are redelivered later.
    await this.client?.endAsync(true);
    this.client = null;
  }

  private async handle(message: InboundMessage): Promise<void> {
    const outcome = await retryUntilStopped(() => this.ingestion.execute(message), {
      delaysMs: this.options.retryDelaysMs ?? [100, 500, 1_000, 5_000, 15_000],
      signal: this.stopping.signal,
      onRetry: (error, attempt, delayMs) =>
        this.logger.warn(
          `Could not forward message from ${message.topic} (attempt ${attempt}, retrying in ${delayMs} ms): ${String(error)}`,
        ),
    });
    if (outcome.status === 'rejected') {
      this.logger.warn(
        `Rejected message on ${message.topic}: ${outcome.reason} (${outcome.detail}); event ${outcome.eventId}`,
      );
    }
  }
}
