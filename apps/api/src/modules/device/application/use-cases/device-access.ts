import { type Principal } from '../../../../shared/auth/principal.js';
import { ForbiddenError, NotFoundError } from '../../../../shared/errors/domain-error.js';
import { DeviceAccessPolicy } from '../../domain/device-access.policy.js';
import { type DeviceRepository } from '../ports.js';

export const deviceNotFound = () => new NotFoundError('Device not found');

/** Devices the actor may not see are reported as missing (no probing of other tenants). */
export async function loadVisibleDevice(devices: DeviceRepository, actor: Principal, id: string) {
  const device = await devices.findById(id);
  if (!device || !DeviceAccessPolicy.canView(actor, device)) throw deviceNotFound();
  return device;
}

/** Visible but not manageable (a user with access) → FORBIDDEN; invisible → NOT_FOUND. */
export async function loadManageableDevice(
  devices: DeviceRepository,
  actor: Principal,
  id: string,
) {
  const device = await loadVisibleDevice(devices, actor, id);
  if (!DeviceAccessPolicy.canManage(actor, device)) {
    throw new ForbiddenError('You cannot manage this device');
  }
  return device;
}
