import { randomUUID } from 'node:crypto';
import { parseTelemetryPayload, type TelemetryReading } from '../../domain/telemetry-payload.js';
import { parseTelemetryTopic } from '../../domain/telemetry-topic.js';
import {
  accept,
  refuse,
  type Checked,
  type Refused,
  type Rejection,
  type RejectionReason,
} from '../../domain/rejection.js';
import type {
  Clock,
  DeviceDirectory,
  InboundMessage,
  KnownDevice,
  TelemetryEventPublisher,
} from '../ports.js';

export type IngestionOutcome =
  | { readonly status: 'accepted'; readonly eventId: string }
  | {
      readonly status: 'rejected';
      readonly eventId: string;
      readonly reason: RejectionReason;
      readonly detail: string;
    };

/** How much of a refused payload the quarantine event keeps. */
const QUARANTINED_PAYLOAD_CHARS = 1024;

/** Device check; a refusal may already know the device (it is then named in the quarantine event). */
type DeviceCheck = Checked<KnownDevice> | (Refused & { readonly device: KnownDevice });

/**
 * Turns one MQTT message into one event: telemetry.raw.v1 when it is a valid
 * reading from a known, active device on its own topic, telemetry.invalid.v1
 * (with the reason) otherwise. Nothing is dropped silently.
 *
 * Throws only when the event cannot be published; the caller then must not
 * acknowledge the message, so the broker delivers it again (at-least-once).
 */
export class IngestTelemetry {
  constructor(
    private readonly directory: DeviceDirectory,
    private readonly publisher: TelemetryEventPublisher,
    private readonly clock: Clock,
  ) {}

  async execute(message: InboundMessage): Promise<IngestionOutcome> {
    const eventId = randomUUID();
    const receivedAt = this.clock.now();

    const source = parseTelemetryTopic(message.topic);
    if (!source) {
      return this.reject(message, eventId, receivedAt, null, {
        reason: 'INVALID_TOPIC',
        detail: `unexpected topic ${message.topic}`,
      });
    }

    const device = await this.resolveDevice(source.tenantId, source.sensorId);
    if (!device.ok) {
      const known = 'device' in device ? device.device : null;
      return this.reject(message, eventId, receivedAt, known, device.rejection);
    }

    const reading = this.readPayload(message.payload, source.sensorId, receivedAt);
    if (!reading.ok) {
      return this.reject(message, eventId, receivedAt, device.value, reading.rejection);
    }

    await this.publisher.publishReceived({
      eventId,
      tenantId: device.value.tenantId,
      deviceId: device.value.deviceId,
      sensorId: source.sensorId,
      measuredAt: reading.value.measuredAt.toISOString(),
      receivedAt: receivedAt.toISOString(),
      temperature: reading.value.temperature,
      humidity: reading.value.humidity,
    });
    return { status: 'accepted', eventId };
  }

  /** The device must exist, be active and publish under its own tenant. */
  private async resolveDevice(tenantId: string, sensorId: string): Promise<DeviceCheck> {
    const device = await this.directory.findBySensorId(sensorId);
    if (!device) {
      return refuse('UNKNOWN_DEVICE', `no device with sensor id ${sensorId}`);
    }
    if (device.tenantId !== tenantId) {
      return {
        ...refuse('TENANT_MISMATCH', `device does not belong to tenant ${tenantId}`),
        device,
      };
    }
    if (!device.active) {
      return { ...refuse('DEVICE_INACTIVE', 'device is deactivated'), device };
    }
    return accept(device);
  }

  private readPayload(payload: Uint8Array, sensorId: string, now: Date): Checked<TelemetryReading> {
    const parsed = parseTelemetryPayload(payload, now);
    if (!parsed.ok) return parsed;
    if (parsed.value.sensorId !== sensorId) {
      return refuse(
        'SENSOR_MISMATCH',
        `payload sensor_id ${parsed.value.sensorId} does not match the topic`,
      );
    }
    return parsed;
  }

  private async reject(
    message: InboundMessage,
    eventId: string,
    receivedAt: Date,
    device: KnownDevice | null,
    rejection: Rejection,
  ): Promise<IngestionOutcome> {
    await this.publisher.publishRejected({
      eventId,
      receivedAt: receivedAt.toISOString(),
      topic: message.topic,
      tenantId: device?.tenantId ?? null,
      deviceId: device?.deviceId ?? null,
      reason: rejection.reason,
      detail: rejection.detail,
      payload: new TextDecoder()
        .decode(message.payload.subarray(0, QUARANTINED_PAYLOAD_CHARS * 4))
        .slice(0, QUARANTINED_PAYLOAD_CHARS),
    });
    return { status: 'rejected', eventId, ...rejection };
  }
}
