import type { Principal } from '../../../shared/auth/principal.js';
import { LogAccessPolicy } from './log-access.policy.js';

const root: Principal = { userId: 'root', tenantId: null, role: 'SYSTEM_ADMIN' };
const admin: Principal = { userId: 'ada', tenantId: 'tenant-a', role: 'COMPANY_ADMIN' };
const user: Principal = { userId: 'uma', tenantId: 'tenant-a', role: 'USER' };

describe('LogAccessPolicy', () => {
  describe('logScope: which log entries a caller may read', () => {
    it('gives a system admin every entry, optionally of one tenant', () => {
      expect(LogAccessPolicy.logScope(root, null, [])).toEqual({});
      expect(LogAccessPolicy.logScope(root, 'tenant-b', [])).toEqual({ tenantId: 'tenant-b' });
    });

    it('limits a company admin to their tenant, whatever tenant they ask for', () => {
      expect(LogAccessPolicy.logScope(admin, 'tenant-b', [])).toEqual({ tenantId: 'tenant-a' });
    });

    it('limits a user to the devices they were given access to', () => {
      expect(LogAccessPolicy.logScope(user, null, ['d1', 'd2'])).toEqual({
        tenantId: 'tenant-a',
        deviceIds: ['d1', 'd2'],
      });
    });
  });

  describe('activityScope: whose log views a caller may review', () => {
    it('lets admins review their tenant (system admins: any, or all)', () => {
      expect(LogAccessPolicy.activityScope(root, null)).toEqual({});
      expect(LogAccessPolicy.activityScope(root, 'tenant-b')).toEqual({ tenantId: 'tenant-b' });
      expect(LogAccessPolicy.activityScope(admin, 'tenant-b')).toEqual({ tenantId: 'tenant-a' });
    });

    it('does not let users review anyone (null)', () => {
      expect(LogAccessPolicy.activityScope(user, null)).toBeNull();
    });
  });
});
