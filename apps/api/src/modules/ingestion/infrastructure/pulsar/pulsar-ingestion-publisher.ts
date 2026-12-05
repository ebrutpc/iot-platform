import { DEVICE_PRESENCE_V1, type DevicePresenceV1 } from '../../../../contracts/device.v1.js';
import {
  TELEMETRY_INVALID_V1,
  TELEMETRY_RAW_V1,
  type TelemetryReceivedV1,
  type TelemetryRejectedV1,
} from '../../../../contracts/telemetry.v1.js';
import type { PulsarPublisher } from '../../../../platform/messaging/pulsar-publisher.js';
import type { IngestionEventPublisher } from '../../application/ports.js';

/** Maps ingestion's events to their topics and keys; the shared PulsarPublisher sends them. */
export class PulsarIngestionPublisher implements IngestionEventPublisher {
  constructor(private readonly pulsar: Pick<PulsarPublisher, 'publish'>) {}

  publishReceived(event: TelemetryReceivedV1): Promise<void> {
    return this.pulsar.publish(TELEMETRY_RAW_V1, {
      key: event.sensorId,
      event,
      eventTime: new Date(event.measuredAt),
    });
  }

  publishRejected(event: TelemetryRejectedV1): Promise<void> {
    return this.pulsar.publish(TELEMETRY_INVALID_V1, {
      key: event.topic,
      event,
      eventTime: new Date(event.receivedAt),
    });
  }

  /** Same key as the readings: one sensor's messages stay in order across both topics' consumers. */
  publishPresence(event: DevicePresenceV1): Promise<void> {
    return this.pulsar.publish(DEVICE_PRESENCE_V1, {
      key: event.sensorId,
      event,
      eventTime: new Date(event.observedAt),
    });
  }
}
