import { type Principal } from '../../../../shared/auth/principal.js';
import { type Page, type PageRequest, assertPageSize } from '../../../../shared/pagination/page.js';
import { DeviceAccessPolicy } from '../../domain/device-access.policy.js';
import { type Device } from '../../domain/device.js';
import { type DeviceRepository } from '../ports.js';

export class ListDevices {
  constructor(private readonly devices: DeviceRepository) {}

  async execute(actor: Principal, page: PageRequest): Promise<Page<Device>> {
    assertPageSize(page.first);
    return this.devices.list(DeviceAccessPolicy.listScope(actor), page);
  }
}
