import type { Principal } from '../../../shared/auth/principal.js';
import { UserAccessPolicy } from './user-access.policy.js';

const systemAdmin: Principal = { userId: 'sa', tenantId: null, role: 'SYSTEM_ADMIN' };
const companyAdmin: Principal = { userId: 'ca', tenantId: 't-1', role: 'COMPANY_ADMIN' };
const user: Principal = { userId: 'u', tenantId: 't-1', role: 'USER' };

const target = (
  over: Partial<{ id: string; tenantId: string | null; role: Principal['role'] }>,
) => ({
  id: 'x',
  tenantId: 't-1',
  role: 'USER' as const,
  ...over,
});

describe('UserAccessPolicy', () => {
  describe('canView', () => {
    it('lets a system admin see everyone', () => {
      expect(UserAccessPolicy.canView(systemAdmin, target({ tenantId: 't-2' }))).toBe(true);
      expect(
        UserAccessPolicy.canView(systemAdmin, target({ tenantId: null, role: 'SYSTEM_ADMIN' })),
      ).toBe(true);
    });

    it('lets a company admin see users of their own tenant only', () => {
      expect(UserAccessPolicy.canView(companyAdmin, target({}))).toBe(true);
      expect(UserAccessPolicy.canView(companyAdmin, target({ tenantId: 't-2' }))).toBe(false);
    });

    it('hides system admins from everyone else', () => {
      const sa = target({ tenantId: null, role: 'SYSTEM_ADMIN' });

      expect(UserAccessPolicy.canView(companyAdmin, sa)).toBe(false);
      expect(UserAccessPolicy.canView(user, sa)).toBe(false);
    });

    it('lets a user see only themselves', () => {
      expect(UserAccessPolicy.canView(user, target({ id: 'u' }))).toBe(true);
      expect(UserAccessPolicy.canView(user, target({ id: 'other' }))).toBe(false);
    });
  });

  describe('canManage', () => {
    it('lets a company admin manage users of their own tenant', () => {
      expect(UserAccessPolicy.canManage(companyAdmin, target({}))).toBe(true);
      expect(UserAccessPolicy.canManage(companyAdmin, target({ tenantId: 't-2' }))).toBe(false);
    });

    it('does not let a user manage anyone, not even themselves', () => {
      expect(UserAccessPolicy.canManage(user, target({ id: 'u' }))).toBe(false);
    });
  });

  describe('canAssignRole', () => {
    it('lets a system admin create any role in any tenant', () => {
      expect(UserAccessPolicy.canAssignRole(systemAdmin, 'COMPANY_ADMIN', 't-2')).toBe(true);
      expect(UserAccessPolicy.canAssignRole(systemAdmin, 'SYSTEM_ADMIN', null)).toBe(true);
    });

    it('limits a company admin to company roles in their own tenant', () => {
      expect(UserAccessPolicy.canAssignRole(companyAdmin, 'USER', 't-1')).toBe(true);
      expect(UserAccessPolicy.canAssignRole(companyAdmin, 'COMPANY_ADMIN', 't-1')).toBe(true);
      expect(UserAccessPolicy.canAssignRole(companyAdmin, 'SYSTEM_ADMIN', null)).toBe(false);
      expect(UserAccessPolicy.canAssignRole(companyAdmin, 'USER', 't-2')).toBe(false);
    });

    it('does not let a user assign roles', () => {
      expect(UserAccessPolicy.canAssignRole(user, 'USER', 't-1')).toBe(false);
    });
  });

  describe('listScope', () => {
    it('describes which users a caller may list', () => {
      expect(UserAccessPolicy.listScope(systemAdmin)).toEqual({
        tenantId: undefined,
        includeSystemAdmins: true,
      });
      expect(UserAccessPolicy.listScope(companyAdmin)).toEqual({
        tenantId: 't-1',
        includeSystemAdmins: false,
      });
      expect(UserAccessPolicy.listScope(user)).toBeNull();
    });
  });
});
