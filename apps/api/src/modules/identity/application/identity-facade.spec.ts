import { IdentityFacade } from './identity-facade.js';
import { createIdentityKit } from './testing/identity-test-kit.js';

/** The identity module's public API, as other modules (device) see it. */
describe('IdentityFacade', () => {
  async function setup() {
    const kit = createIdentityKit();
    const acme = await kit.seedTenant('Acme');
    const globex = await kit.seedTenant('Globex');
    const acmeUser = await kit.seedUser('USER', acme.id);
    const globexUser = await kit.seedUser('USER', globex.id);
    const facade = new IdentityFacade(kit.repos.tenants, kit.repos.users);
    return { facade, acme, acmeUser, globexUser };
  }

  it('tells whether a tenant exists', async () => {
    const { facade, acme } = await setup();

    await expect(facade.tenantExists(acme.id)).resolves.toBe(true);
    await expect(facade.tenantExists('00000000-0000-4000-8000-000000000000')).resolves.toBe(false);
  });

  it('returns only the users that belong to the tenant', async () => {
    const { facade, acme, acmeUser, globexUser } = await setup();

    const ids = await facade.usersInTenant(acme.id, [
      acmeUser.user.id,
      globexUser.user.id,
      'unknown',
    ]);

    expect(ids).toEqual([acmeUser.user.id]);
  });
});
