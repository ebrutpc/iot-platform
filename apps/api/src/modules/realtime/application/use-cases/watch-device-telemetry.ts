import type { TelemetryReceivedV1 } from '../../../../contracts/telemetry.v1.js';
import { filterAsyncIterator } from '../../../../shared/async/filter-async-iterator.js';
import type { Principal } from '../../../../shared/auth/principal.js';
import type { DeviceAccess, LiveFeed } from '../ports.js';
import { requireVisibleDevice } from '../support/require-visible-device.js';

/**
 * Live readings of one device. Access is checked once, when subscribing: a
 * reading stream is high-volume, and a revoked user loses it on reconnect
 * (access tokens are short-lived).
 */
export class WatchDeviceTelemetry {
  constructor(
    private readonly access: DeviceAccess,
    private readonly feed: LiveFeed,
  ) {}

  async execute(
    actor: Principal,
    deviceId: string,
  ): Promise<AsyncIterableIterator<TelemetryReceivedV1>> {
    await requireVisibleDevice(this.access, actor, deviceId);
    return filterAsyncIterator(this.feed.telemetry(), (reading) => reading.deviceId === deviceId);
  }
}
