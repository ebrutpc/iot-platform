import { randomUUID } from 'node:crypto';
import { parseDeviceTopic } from '../../domain/device-topic.js';
import { parsePresenceSignal } from '../../domain/presence-signal.js';
import type { Rejection } from '../../domain/rejection.js';
import type { Clock, DeviceDirectory, InboundMessage, IngestionEventPublisher } from '../ports.js';
import { resolveDevice } from '../support/resolve-device.js';
import type { IngestionOutcome } from '../support/ingestion-outcome.js';

/**
 * Turns a heartbeat or a status message (incl. a last will) of a known, active
 * device into device.presence.v1. The time is the platform's, not the device's:
 * liveness must not depend on device clocks.
 *
 * Refused signals are only reported to the caller (and logged there): unlike
 * readings there is nothing worth keeping in a quarantine.
 */
export class IngestPresence {
  constructor(
    private readonly directory: DeviceDirectory,
    private readonly publisher: IngestionEventPublisher,
    private readonly clock: Clock,
  ) {}

  async execute(message: InboundMessage): Promise<IngestionOutcome> {
    const eventId = randomUUID();
    const topic = parseDeviceTopic(message.topic);
    if (!topic || topic.channel === 'telemetry') {
      return rejected(eventId, {
        reason: 'INVALID_TOPIC',
        detail: `not a presence topic: ${message.topic}`,
      });
    }

    const device = await resolveDevice(this.directory, topic);
    if (!device.ok) return rejected(eventId, device.rejection);

    const signal = parsePresenceSignal(topic.channel, message.payload);
    if (!signal.ok) return rejected(eventId, signal.rejection);

    await this.publisher.publishPresence({
      eventId,
      tenantId: device.value.tenantId,
      deviceId: device.value.deviceId,
      sensorId: topic.sensorId,
      kind: signal.value,
      observedAt: this.clock.now().toISOString(),
    });
    return { status: 'accepted', eventId };
  }
}

function rejected(eventId: string, rejection: Rejection): IngestionOutcome {
  return { status: 'rejected', eventId, ...rejection };
}
