import type { Principal, Role } from '../../../shared/auth/principal.js';

/** The parts of a user a policy needs to decide on. */
export interface UserRef {
  id: string;
  tenantId: string | null;
  role: Role;
}

/** Which users a caller may list; null means the caller may not list users at all. */
export interface UserListScope {
  tenantId: string | undefined;
  includeSystemAdmins: boolean;
}

/**
 * Who may see and manage which users (specification/policy pattern).
 *  - SYSTEM_ADMIN: everything; invisible to everyone else.
 *  - COMPANY_ADMIN: users of their own tenant.
 *  - USER: only themselves, read-only.
 */
export const UserAccessPolicy = {
  canView(actor: Principal, target: UserRef): boolean {
    if (actor.role === 'SYSTEM_ADMIN') return true;
    if (target.role === 'SYSTEM_ADMIN') return false;
    if (actor.role === 'COMPANY_ADMIN') return target.tenantId === actor.tenantId;
    return target.id === actor.userId;
  },

  canManage(actor: Principal, target: UserRef): boolean {
    if (actor.role === 'SYSTEM_ADMIN') return true;
    if (actor.role !== 'COMPANY_ADMIN' || target.role === 'SYSTEM_ADMIN') return false;
    return target.tenantId === actor.tenantId;
  },

  canAssignRole(actor: Principal, role: Role, tenantId: string | null): boolean {
    if (actor.role === 'SYSTEM_ADMIN') return true;
    if (actor.role !== 'COMPANY_ADMIN' || role === 'SYSTEM_ADMIN') return false;
    return tenantId === actor.tenantId;
  },

  listScope(actor: Principal): UserListScope | null {
    if (actor.role === 'SYSTEM_ADMIN') return { tenantId: undefined, includeSystemAdmins: true };
    if (actor.role === 'COMPANY_ADMIN') {
      return { tenantId: actor.tenantId ?? undefined, includeSystemAdmins: false };
    }
    return null;
  },
};
