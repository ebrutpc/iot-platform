import type { Principal } from '../../../../shared/auth/principal.js';
import { NotFoundError } from '../../../../shared/errors/domain-error.js';
import type { DeviceAccess } from '../ports.js';

/** A device the caller may not see is reported as missing (like the device queries do). */
export async function requireVisibleDevice(
  access: DeviceAccess,
  actor: Principal,
  deviceId: string,
): Promise<void> {
  if (!(await access.canView(actor, deviceId))) throw new NotFoundError('Device not found');
}
