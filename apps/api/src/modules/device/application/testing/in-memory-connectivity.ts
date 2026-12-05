import { ConcurrencyConflictError } from '../../../../shared/errors/concurrency-conflict-error.js';
import {
  DeviceConnectivity,
  type ConnectivityChanged,
  type ConnectivityProps,
} from '../../domain/device-connectivity.js';
import type { ConnectivityRepository } from '../ports.js';

const snapshot = (c: DeviceConnectivity): ConnectivityProps => ({
  deviceId: c.deviceId,
  tenantId: c.tenantId,
  status: c.status,
  lastSeenAt: c.lastSeenAt,
  changedAt: c.changedAt,
  version: c.version,
});

/** Same semantics as the PostgreSQL repository (checked by the shared contract tests). */
export class InMemoryConnectivityRepository implements ConnectivityRepository {
  private readonly rows = new Map<string, ConnectivityProps>();
  /** What the outbox received, in order. */
  readonly outbox: ConnectivityChanged[] = [];

  find(deviceId: string): Promise<DeviceConnectivity | null> {
    const row = this.rows.get(deviceId);
    return Promise.resolve(row ? DeviceConnectivity.restore(row) : null);
  }

  findOnlineSilentSince(cutoff: Date, limit: number): Promise<DeviceConnectivity[]> {
    return Promise.resolve(
      [...this.rows.values()]
        .filter((r) => r.status === 'ONLINE' && r.lastSeenAt !== null && r.lastSeenAt < cutoff)
        .sort((a, b) => a.lastSeenAt!.getTime() - b.lastSeenAt!.getTime())
        .slice(0, limit)
        .map((r) => DeviceConnectivity.restore(r)),
    );
  }

  save(connectivity: DeviceConnectivity): Promise<void> {
    const stored = this.rows.get(connectivity.deviceId);
    if ((stored?.version ?? 0) !== connectivity.version) {
      return Promise.reject(new ConcurrencyConflictError('Device connectivity'));
    }
    this.outbox.push(...connectivity.pullChanges());
    connectivity.markSaved();
    this.rows.set(connectivity.deviceId, snapshot(connectivity));
    return Promise.resolve();
  }
}
