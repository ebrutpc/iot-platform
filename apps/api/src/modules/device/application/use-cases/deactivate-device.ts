import { type Principal } from '../../../../shared/auth/principal.js';
import { type Device } from '../../domain/device.js';
import { type BrokerCredentials, type Clock, type DeviceRepository } from '../ports.js';
import { loadManageableDevice } from '../support/device-access.js';

export class DeactivateDevice {
  constructor(
    private readonly devices: DeviceRepository,
    private readonly broker: BrokerCredentials,
    private readonly clock: Clock,
  ) {}

  /**
   * Stops the device for good: it can no longer connect, and ingestion drops
   * anything still in flight because the device is inactive. Safe to repeat
   * (a failed broker call is fixed by calling again).
   */
  async execute(actor: Principal, id: string): Promise<Device> {
    const device = await loadManageableDevice(this.devices, actor, id);
    if (device.deactivate(this.clock.now())) await this.devices.save(device);
    await this.broker.revoke(device.sensorId.value);
    return device;
  }
}
