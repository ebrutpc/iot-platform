import type { DeviceInfo } from '../../device/index.js';
import type { DeviceDirectory, KnownDevice } from '../application/ports.js';

interface Entry {
  readonly device: KnownDevice | null;
  readonly expiresAt: number;
}

export interface CacheOptions {
  /** How long an answer is reused. Bounds how late a deactivation is noticed here. */
  readonly ttlMs: number;
  readonly maxEntries: number;
  readonly now?: () => number;
}

/**
 * DeviceDirectory over the device module's facade, with a short-lived cache:
 * every message needs this lookup, the answer rarely changes.
 *
 * Staleness is acceptable: a deactivated device also loses its broker
 * credentials immediately, so it cannot keep publishing for the TTL.
 */
export class CachedDeviceDirectory implements DeviceDirectory {
  private readonly entries = new Map<string, Entry>();
  private readonly now: () => number;

  constructor(
    private readonly devices: { findBySensorId(sensorId: string): Promise<DeviceInfo | null> },
    private readonly options: CacheOptions,
  ) {
    this.now = options.now ?? Date.now;
  }

  async findBySensorId(sensorId: string): Promise<KnownDevice | null> {
    const cached = this.entries.get(sensorId);
    if (cached && cached.expiresAt > this.now()) return cached.device;

    const info = await this.devices.findBySensorId(sensorId);
    const device = info && {
      deviceId: info.deviceId,
      tenantId: info.tenantId,
      active: info.active,
    };
    this.remember(sensorId, device);
    return device;
  }

  private remember(sensorId: string, device: KnownDevice | null): void {
    this.entries.delete(sensorId);
    if (this.entries.size >= this.options.maxEntries) {
      // Maps iterate in insertion order: the first key is the oldest entry.
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    this.entries.set(sensorId, { device, expiresAt: this.now() + this.options.ttlMs });
  }
}
