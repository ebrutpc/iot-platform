import type { DeviceConnectivityChangedV1 } from '../../../contracts/device.v1.js';
import type { TelemetryReceivedV1 } from '../../../contracts/telemetry.v1.js';
import type { Principal } from '../../../shared/auth/principal.js';

/*
 * Ports of the realtime module. It has no state of its own: it relays events
 * other modules publish to the clients allowed to see them.
 */

/** Consumer-defined view of device access (implemented over DeviceFacade). */
export interface DeviceAccess {
  canView(actor: Principal, deviceId: string): Promise<boolean>;
}

/** Events as they happen on this instance; each call is a new, independent stream. */
export interface LiveFeed {
  telemetry(): AsyncIterator<TelemetryReceivedV1>;
  connectivity(): AsyncIterator<DeviceConnectivityChangedV1>;
}

export const DEVICE_ACCESS = Symbol('RealtimeDeviceAccess');
export const LIVE_FEED = Symbol('LiveFeed');
