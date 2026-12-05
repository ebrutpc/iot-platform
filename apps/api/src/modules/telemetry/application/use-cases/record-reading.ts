import type { TelemetryReceivedV1 } from '../../../../contracts/telemetry.v1.js';
import type { ReadingWriter } from '../ports.js';

/**
 * Stores the reading carried by a telemetry.raw.v1 event. Idempotent by the
 * natural key (device, measuredAt), so redeliveries need no inbox table.
 */
export class RecordReading {
  constructor(private readonly readings: ReadingWriter) {}

  async execute(event: TelemetryReceivedV1): Promise<{ stored: boolean }> {
    const stored = await this.readings.saveIfAbsent({
      deviceId: event.deviceId,
      tenantId: event.tenantId,
      measuredAt: new Date(event.measuredAt),
      temperature: event.temperature,
      humidity: event.humidity,
      receivedAt: new Date(event.receivedAt),
      eventId: event.eventId,
    });
    return { stored };
  }
}
