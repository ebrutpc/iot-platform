import type { Principal } from '../../../shared/auth/principal.js';

/** The parts of a device a policy needs to decide on. */
export interface DeviceRef {
  tenantId: string;
  permittedUserIds: readonly string[];
}

/** Which devices a caller may list: optionally one tenant, optionally only those granted to one user. */
export interface DeviceListScope {
  tenantId?: string;
  permittedUserId?: string;
}

/**
 * Who may see and manage which devices (specification/policy pattern).
 *  - SYSTEM_ADMIN: every device.
 *  - COMPANY_ADMIN: every device of their tenant.
 *  - USER: devices of their tenant they were explicitly given access to.
 * This is the single source of truth: the device facade exposes it to other
 * modules (telemetry queries, realtime subscriptions) instead of them re-implementing it.
 */
export const DeviceAccessPolicy = {
  canView(actor: Principal, device: DeviceRef): boolean {
    if (actor.role === 'SYSTEM_ADMIN') return true;
    if (device.tenantId !== actor.tenantId) return false;
    return actor.role === 'COMPANY_ADMIN' || device.permittedUserIds.includes(actor.userId);
  },

  canManage(actor: Principal, device: DeviceRef): boolean {
    if (actor.role === 'SYSTEM_ADMIN') return true;
    return actor.role === 'COMPANY_ADMIN' && device.tenantId === actor.tenantId;
  },

  canRegisterIn(actor: Principal, tenantId: string): boolean {
    if (actor.role === 'SYSTEM_ADMIN') return true;
    return actor.role === 'COMPANY_ADMIN' && tenantId === actor.tenantId;
  },

  listScope(actor: Principal): DeviceListScope {
    if (actor.role === 'SYSTEM_ADMIN') return {};
    const tenantId = actor.tenantId ?? undefined;
    if (actor.role === 'COMPANY_ADMIN') return { tenantId };
    return { tenantId, permittedUserId: actor.userId };
  },
};
