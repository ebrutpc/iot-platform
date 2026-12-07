import {
  collectDefaultMetrics,
  Counter,
  Gauge,
  Histogram,
  Registry,
  type GaugeConfiguration,
} from '@prometheus-io/client';

/**
 * Prometheus metrics of this process, served at GET /metrics. One registry
 * per process (metrics are process-wide by nature); modules define their own
 * metrics on it. Names: iot_<what>_<unit>.
 */
export const metricsRegistry = new Registry();
collectDefaultMetrics({ register: metricsRegistry });

/** Messages handled by Pulsar consumers (ack: done; nack: to be redelivered or dead-lettered). */
export const messagesProcessed = new Counter({
  name: 'iot_messages_processed_total',
  help: 'Messages handled by Pulsar consumers, by subscription and outcome (ack, nack).',
  labelNames: ['subscription', 'outcome'] as const,
  registers: [metricsRegistry],
});

export const messageProcessingSeconds = new Histogram({
  name: 'iot_message_processing_seconds',
  help: 'Time to handle one Pulsar message, by subscription.',
  labelNames: ['subscription'] as const,
  buckets: [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
  registers: [metricsRegistry],
});

/**
 * A gauge whose value is read when Prometheus scrapes (e.g. a count in the
 * database). Re-registering replaces the previous one, so a re-created
 * application (tests) reads through its own dependencies.
 */
export function registerScrapedGauge(
  config: Omit<GaugeConfiguration<string>, 'registers' | 'collect'>,
  read: () => Promise<number>,
): Gauge {
  metricsRegistry.removeSingleMetric(config.name);
  return new Gauge({
    ...config,
    registers: [metricsRegistry],
    async collect() {
      this.set(await read());
    },
  });
}
