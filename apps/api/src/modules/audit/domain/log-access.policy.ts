import type { Principal } from '../../../shared/auth/principal.js';

/** Which log entries to read: optionally one tenant, optionally only some devices. */
export interface LogScope {
  tenantId?: string;
  deviceIds?: readonly string[];
}

/** Whose log views to review: optionally one tenant. */
export interface ActivityScope {
  tenantId?: string;
}

/**
 * Who may read the logs and review who read them ("logs are protected from
 * unauthorized access"; company admins "review user behaviour").
 *  - SYSTEM_ADMIN: everything, optionally narrowed to a tenant.
 *  - COMPANY_ADMIN: their tenant.
 *  - USER: log entries of the devices they may see; no reviewing.
 * A system admin's own views have no tenant, so tenant reviews never show them.
 */
export const LogAccessPolicy = {
  logScope(
    actor: Principal,
    requestedTenantId: string | null,
    permittedDeviceIds: readonly string[],
  ): LogScope {
    if (actor.role === 'SYSTEM_ADMIN')
      return requestedTenantId ? { tenantId: requestedTenantId } : {};
    const tenantId = actor.tenantId ?? undefined;
    if (actor.role === 'COMPANY_ADMIN') return { tenantId };
    return { tenantId, deviceIds: permittedDeviceIds };
  },

  activityScope(actor: Principal, requestedTenantId: string | null): ActivityScope | null {
    if (actor.role === 'SYSTEM_ADMIN')
      return requestedTenantId ? { tenantId: requestedTenantId } : {};
    if (actor.role === 'COMPANY_ADMIN') return { tenantId: actor.tenantId ?? undefined };
    return null;
  },
};
