import { type Principal } from '../../../../shared/auth/principal.js';
import { ValidationError } from '../../../../shared/errors/domain-error.js';
import { type Device } from '../../domain/device.js';
import { type DeviceRepository, type IdentityLookup } from '../ports.js';
import { loadManageableDevice } from '../support/device-access.js';

export class SetDevicePermissions {
  constructor(
    private readonly devices: DeviceRepository,
    private readonly identity: IdentityLookup,
  ) {}

  /** Replaces the list of users (role USER) who may see the device. */
  async execute(actor: Principal, id: string, userIds: string[]): Promise<Device> {
    const device = await loadManageableDevice(this.devices, actor, id);
    const wanted = [...new Set(userIds)];
    const known = await this.identity.usersInTenant(device.tenantId, wanted);
    if (known.length !== wanted.length) {
      throw new ValidationError("Every user must exist and belong to the device's tenant");
    }
    device.setPermittedUsers(wanted);
    await this.devices.save(device);
    return device;
  }
}
