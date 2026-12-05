import { ForbiddenError } from '../../../../shared/errors/domain-error.js';
import { createIdentityKit } from '../testing/identity-test-kit.js';

describe('tenant use cases', () => {
  it('lets a system admin create and list tenants', async () => {
    const kit = createIdentityKit();
    const { principal: admin } = await kit.seedUser('SYSTEM_ADMIN', null);

    const created = await kit.createTenant.execute(admin, 'Acme Cold Chain');
    const page = await kit.listTenants.execute(admin, { first: 10 });

    expect(page.items.map((t) => t.name)).toEqual(['Acme Cold Chain']);
    expect(page.items[0]?.id).toBe(created.id);
  });

  it('keeps company admins out of tenant management (they only know their own tenant)', async () => {
    const kit = createIdentityKit();
    const tenant = await kit.seedTenant();
    const { principal: companyAdmin } = await kit.seedUser('COMPANY_ADMIN', tenant.id);

    await expect(kit.createTenant.execute(companyAdmin, 'Other')).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(kit.listTenants.execute(companyAdmin, { first: 10 })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });
});
