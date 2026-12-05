import type { Principal } from '../../../shared/auth/principal.js';
import { DeviceAccessPolicy } from './device-access.policy.js';

const systemAdmin: Principal = { userId: 'sa', tenantId: null, role: 'SYSTEM_ADMIN' };
const companyAdmin: Principal = { userId: 'ca', tenantId: 't-1', role: 'COMPANY_ADMIN' };
const user: Principal = { userId: 'u-1', tenantId: 't-1', role: 'USER' };

const device = (tenantId = 't-1', permittedUserIds: string[] = []) => ({
  tenantId,
  permittedUserIds,
});

describe('DeviceAccessPolicy', () => {
  it('lets a system admin see and manage every device', () => {
    expect(DeviceAccessPolicy.canView(systemAdmin, device('t-2'))).toBe(true);
    expect(DeviceAccessPolicy.canManage(systemAdmin, device('t-2'))).toBe(true);
  });

  it('lets a company admin see and manage the devices of their tenant only', () => {
    expect(DeviceAccessPolicy.canView(companyAdmin, device())).toBe(true);
    expect(DeviceAccessPolicy.canManage(companyAdmin, device())).toBe(true);
    expect(DeviceAccessPolicy.canView(companyAdmin, device('t-2'))).toBe(false);
  });

  it('lets a user see only devices they were given, and manage none', () => {
    expect(DeviceAccessPolicy.canView(user, device('t-1', ['u-1']))).toBe(true);
    expect(DeviceAccessPolicy.canView(user, device('t-1', ['u-2']))).toBe(false);
    expect(DeviceAccessPolicy.canManage(user, device('t-1', ['u-1']))).toBe(false);
  });

  it('never lets a permission leak across tenants', () => {
    expect(DeviceAccessPolicy.canView(user, device('t-2', ['u-1']))).toBe(false);
  });

  it('decides where devices may be registered', () => {
    expect(DeviceAccessPolicy.canRegisterIn(systemAdmin, 't-9')).toBe(true);
    expect(DeviceAccessPolicy.canRegisterIn(companyAdmin, 't-1')).toBe(true);
    expect(DeviceAccessPolicy.canRegisterIn(companyAdmin, 't-2')).toBe(false);
    expect(DeviceAccessPolicy.canRegisterIn(user, 't-1')).toBe(false);
  });

  it('describes which devices a caller may list', () => {
    expect(DeviceAccessPolicy.listScope(systemAdmin)).toEqual({});
    expect(DeviceAccessPolicy.listScope(companyAdmin)).toEqual({ tenantId: 't-1' });
    expect(DeviceAccessPolicy.listScope(user)).toEqual({ tenantId: 't-1', permittedUserId: 'u-1' });
  });
});
