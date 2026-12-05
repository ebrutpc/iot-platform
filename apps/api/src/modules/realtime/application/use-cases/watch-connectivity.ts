import type { DeviceConnectivityChangedV1 } from '../../../../contracts/device.v1.js';
import { filterAsyncIterator } from '../../../../shared/async/filter-async-iterator.js';
import type { Principal } from '../../../../shared/auth/principal.js';
import type { DeviceAccess, LiveFeed } from '../ports.js';
import { requireVisibleDevice } from '../support/require-visible-device.js';

/**
 * Live connectivity changes: of one device, or of every device the caller
 * can see. In the second case access is checked per change (changes are rare,
 * and the set of visible devices may change while subscribed).
 */
export class WatchConnectivity {
  constructor(
    private readonly access: DeviceAccess,
    private readonly feed: LiveFeed,
  ) {}

  async execute(
    actor: Principal,
    deviceId: string | null,
  ): Promise<AsyncIterableIterator<DeviceConnectivityChangedV1>> {
    if (deviceId) {
      await requireVisibleDevice(this.access, actor, deviceId);
      return filterAsyncIterator(this.feed.connectivity(), (c) => c.deviceId === deviceId);
    }
    return filterAsyncIterator(this.feed.connectivity(), (c) =>
      this.access.canView(actor, c.deviceId),
    );
  }
}
