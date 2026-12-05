import { NotFoundError } from '../../../../shared/errors/domain-error.js';
import { createIdentityKit } from '../testing/identity-test-kit.js';

async function setup() {
  const kit = createIdentityKit();
  const tenant = await kit.seedTenant();
  const owner = await kit.seedUser('COMPANY_ADMIN', tenant.id);
  const colleague = await kit.seedUser('COMPANY_ADMIN', tenant.id);
  return { kit, owner, colleague };
}

describe('API keys', () => {
  it('returns the plaintext once and authenticates as its owner', async () => {
    const { kit, owner } = await setup();

    const { plaintext } = await kit.createApiKey.execute(owner.principal, 'grafana');

    await expect(kit.authenticateApiKey.authenticate(plaintext)).resolves.toEqual(owner.principal);
  });

  it('acts with the owner’s current role', async () => {
    const { kit, owner } = await setup();
    const { plaintext } = await kit.createApiKey.execute(owner.principal, 'ci');
    const stored = (await kit.repos.users.findById(owner.user.id))!;
    stored.changeRole('USER');
    await kit.repos.users.save(stored);

    await expect(kit.authenticateApiKey.authenticate(plaintext)).resolves.toMatchObject({
      role: 'USER',
    });
  });

  it('lists the caller’s keys without secrets', async () => {
    const { kit, owner, colleague } = await setup();
    await kit.createApiKey.execute(owner.principal, 'a');
    await kit.createApiKey.execute(colleague.principal, 'b');

    const keys = await kit.listApiKeys.execute(owner.principal);

    expect(keys.map((k) => k.name)).toEqual(['a']);
  });

  it('stops authenticating once revoked', async () => {
    const { kit, owner } = await setup();
    const { apiKey, plaintext } = await kit.createApiKey.execute(owner.principal, 'ci');

    await kit.revokeApiKey.execute(owner.principal, apiKey.id);

    await expect(kit.authenticateApiKey.authenticate(plaintext)).resolves.toBeNull();
  });

  it('does not let someone else revoke a key', async () => {
    const { kit, owner, colleague } = await setup();
    const { apiKey } = await kit.createApiKey.execute(owner.principal, 'ci');

    await expect(kit.revokeApiKey.execute(colleague.principal, apiKey.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it.each(['iotk_0123456789ab_wrong', 'nonsense'])('rejects %j', async (key) => {
    const { kit } = await setup();

    await expect(kit.authenticateApiKey.authenticate(key)).resolves.toBeNull();
  });
});
