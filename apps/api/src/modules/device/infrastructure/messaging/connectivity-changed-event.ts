import { randomUUID } from 'node:crypto';
import {
  DEVICE_CONNECTIVITY_CHANGED_V1,
  type DeviceConnectivityChangedV1,
} from '../../../../contracts/device.v1.js';
import type { OutboxMessage } from '../../../../platform/messaging/outbox/outbox.js';
import type { ConnectivityChanged } from '../../domain/device-connectivity.js';

/** Domain change → public event, keyed by device so consumers see its changes in order. */
export function connectivityChangedMessage(change: ConnectivityChanged): OutboxMessage {
  const event: DeviceConnectivityChangedV1 = {
    eventId: randomUUID(),
    tenantId: change.tenantId,
    deviceId: change.deviceId,
    status: change.status,
    previousStatus: change.previousStatus,
    reason: change.reason,
    changedAt: change.changedAt.toISOString(),
    lastSeenAt: change.lastSeenAt.toISOString(),
  };
  return {
    topic: DEVICE_CONNECTIVITY_CHANGED_V1,
    key: change.deviceId,
    event,
    eventTime: change.changedAt,
  };
}
