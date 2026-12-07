import type Pulsar from 'pulsar-client';
import { z } from 'zod';
import {
  DEVICE_CONNECTIVITY_CHANGED_V1,
  DeviceConnectivityChangedV1,
} from '../../../../contracts/device.v1.js';
import { TELEMETRY_INVALID_V1, TelemetryRejectedV1 } from '../../../../contracts/telemetry.v1.js';
import type { MessageHandler } from '../../../../platform/messaging/pulsar-consumer.js';
import type { RecordLogEntry } from '../../application/use-cases/record-log-entry.js';
import type { LogEntry } from '../../domain/log-entry.js';

/*
 * Translation of other modules' events into log entries (anti-corruption
 * layer): the audit domain knows log entries, not event contracts.
 */

const STORED_PAYLOAD_CHARS = 500;

const OFFLINE_BECAUSE: Record<DeviceConnectivityChangedV1['reason'], string> = {
  DISCONNECTED: 'connection lost',
  TIMEOUT: 'no heartbeat for too long',
  HEARTBEAT: 'heartbeat', // not a reason to go offline; kept for completeness
};

export function connectivityLogEntry(e: DeviceConnectivityChangedV1): LogEntry {
  const online = e.status === 'ONLINE';
  return {
    id: e.eventId,
    tenantId: e.tenantId,
    deviceId: e.deviceId,
    occurredAt: new Date(e.changedAt),
    level: online ? 'INFO' : 'WARN',
    kind: online ? 'DEVICE_ONLINE' : 'DEVICE_OFFLINE',
    message: online ? 'Device went online' : `Device went offline: ${OFFLINE_BECAUSE[e.reason]}`,
    details: { previousStatus: e.previousStatus, reason: e.reason, lastSeenAt: e.lastSeenAt },
  };
}

export function rejectedTelemetryLogEntry(e: TelemetryRejectedV1): LogEntry {
  return {
    id: e.eventId,
    tenantId: e.tenantId,
    deviceId: e.deviceId,
    occurredAt: new Date(e.receivedAt),
    level: 'WARN',
    kind: 'TELEMETRY_REJECTED',
    message: `Telemetry rejected (${e.reason}): ${e.detail}`,
    details: {
      reason: e.reason,
      detail: e.detail,
      topic: e.topic,
      payload: e.payload.slice(0, STORED_PAYLOAD_CHARS),
    },
  };
}

function logHandler<T>(
  record: RecordLogEntry,
  topic: string,
  schema: z.ZodType<T>,
  toEntry: (event: T) => LogEntry,
): MessageHandler {
  return async (message: Pulsar.Message) => {
    const parsed = schema.safeParse(JSON.parse(message.getData().toString()));
    if (!parsed.success) {
      throw new Error(`Invalid ${topic} message: ${z.prettifyError(parsed.error)}`);
    }
    await record.execute(toEntry(parsed.data));
  };
}

export const connectivityLogHandler = (record: RecordLogEntry) =>
  logHandler(
    record,
    DEVICE_CONNECTIVITY_CHANGED_V1,
    DeviceConnectivityChangedV1,
    connectivityLogEntry,
  );

export const rejectedTelemetryLogHandler = (record: RecordLogEntry) =>
  logHandler(record, TELEMETRY_INVALID_V1, TelemetryRejectedV1, rejectedTelemetryLogEntry);
