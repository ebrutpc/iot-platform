import { type Principal } from '../../../../shared/auth/principal.js';
import { type Device } from '../../domain/device.js';
import { type DeviceRepository } from '../ports.js';
import { loadVisibleDevice } from '../support/device-access.js';

export class GetDevice {
  constructor(private readonly devices: DeviceRepository) {}

  execute(actor: Principal, id: string): Promise<Device> {
    return loadVisibleDevice(this.devices, actor, id);
  }
}
