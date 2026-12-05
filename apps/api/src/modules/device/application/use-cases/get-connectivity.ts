import type { ConnectivityStatus } from '../../domain/device-connectivity.js';
import type { ConnectivityRepository } from '../ports.js';

export interface ConnectivityView {
  status: ConnectivityStatus;
  lastSeenAt: Date | null;
  changedAt: Date | null;
}

/** Access to the device is checked by the caller (the Device it resolves on). */
export class GetConnectivity {
  constructor(private readonly connectivity: ConnectivityRepository) {}

  async execute(deviceId: string): Promise<ConnectivityView> {
    const found = await this.connectivity.find(deviceId);
    if (!found) return { status: 'UNKNOWN', lastSeenAt: null, changedAt: null };
    return { status: found.status, lastSeenAt: found.lastSeenAt, changedAt: found.changedAt };
  }
}
