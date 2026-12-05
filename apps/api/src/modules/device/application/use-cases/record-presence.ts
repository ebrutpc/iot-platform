import type { DevicePresenceV1 } from '../../../../contracts/device.v1.js';
import { DeviceConnectivity } from '../../domain/device-connectivity.js';
import type { ConnectivityRepository } from '../ports.js';

/**
 * Applies a heartbeat or last-will signal to the device's connectivity.
 * Idempotent: a replayed or older signal changes nothing and emits nothing.
 * A concurrent save surfaces as ConcurrencyConflictError, so the consumer
 * nacks and the signal is applied again on a fresh read.
 */
export class RecordPresence {
  constructor(private readonly connectivity: ConnectivityRepository) {}

  async execute(presence: DevicePresenceV1): Promise<void> {
    const current =
      (await this.connectivity.find(presence.deviceId)) ??
      DeviceConnectivity.unknown(presence.deviceId, presence.tenantId);
    const at = new Date(presence.observedAt);

    if (presence.kind === 'HEARTBEAT') current.heartbeat(at);
    else current.disconnected(at);

    await this.connectivity.save(current);
  }
}
