import { Counter } from '@prometheus-io/client';
import { metricsRegistry } from '../../../../platform/observability/metrics.js';

/** MQTT messages ingested, by channel (telemetry, heartbeat, status), outcome and rejection reason. */
export const ingestedMessages = new Counter({
  name: 'iot_ingested_messages_total',
  help: 'MQTT messages ingested, by channel, outcome (accepted, rejected) and rejection reason.',
  labelNames: ['channel', 'outcome', 'reason'] as const,
  registers: [metricsRegistry],
});
