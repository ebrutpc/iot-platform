import { UnauthenticatedError } from '../../../../shared/errors/domain-error.js';
import { createIdentityKit, REFRESH_TTL_MS } from '../testing/identity-test-kit.js';

const PASSWORD = 'correct-horse-battery';

async function loggedIn() {
  const kit = createIdentityKit();
  const tenant = await kit.seedTenant();
  const { user } = await kit.seedUser('COMPANY_ADMIN', tenant.id, 'ca@acme.io');
  const session = await kit.login.execute({ email: 'ca@acme.io', password: PASSWORD });
  return { kit, user, session };
}

describe('Login', () => {
  it('returns an access token for the user and a refresh token', async () => {
    const { user, session } = await loggedIn();

    expect(session.accessToken).toBe(`access:${user.id}:COMPANY_ADMIN:${user.tenantId}`);
    expect(session.refreshToken).toMatch(/^[0-9a-f-]{36}\..+/);
  });

  it('accepts the e-mail in any case', async () => {
    const { kit } = await loggedIn();

    await expect(
      kit.login.execute({ email: ' CA@Acme.io', password: PASSWORD }),
    ).resolves.toBeDefined();
  });

  it.each([
    ['a wrong password', 'ca@acme.io', 'wrong-password'],
    ['an unknown e-mail', 'nobody@acme.io', PASSWORD],
    ['a malformed e-mail', 'not-an-email', PASSWORD],
  ])('fails the same way for %s', async (_case, email, password) => {
    const { kit } = await loggedIn();

    await expect(kit.login.execute({ email, password })).rejects.toThrow(
      new UnauthenticatedError('Invalid e-mail or password'),
    );
  });
});

describe('RefreshSession', () => {
  it('rotates the refresh token and issues a new access token', async () => {
    const { kit, session } = await loggedIn();

    const next = await kit.refreshSession.execute(session.refreshToken);

    expect(next.refreshToken).not.toBe(session.refreshToken);
    expect(next.accessToken).toBe(session.accessToken);
  });

  it('reflects a role change made since login', async () => {
    const { kit, user, session } = await loggedIn();
    const stored = (await kit.repos.users.findById(user.id))!;
    stored.changeRole('USER');
    await kit.repos.users.save(stored);

    const next = await kit.refreshSession.execute(session.refreshToken);

    expect(next.accessToken).toContain(':USER:');
  });

  it('detects reuse of a rotated token and revokes the whole family', async () => {
    const { kit, session } = await loggedIn();
    const next = await kit.refreshSession.execute(session.refreshToken);

    await expect(kit.refreshSession.execute(session.refreshToken)).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
    // The attacker's replay also logged out the legitimate holder of the newer token.
    await expect(kit.refreshSession.execute(next.refreshToken)).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
  });

  it('lets only one of two concurrent refreshes with the same token win', async () => {
    const { kit, session } = await loggedIn();

    const results = await Promise.allSettled([
      kit.refreshSession.execute(session.refreshToken),
      kit.refreshSession.execute(session.refreshToken),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });

  it('rejects an expired refresh token', async () => {
    const { kit, session } = await loggedIn();
    kit.clock.advance(REFRESH_TTL_MS + 1);

    await expect(kit.refreshSession.execute(session.refreshToken)).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
  });

  it.each(['garbage', '00000000-0000-0000-0000-000000000000.secret'])(
    'rejects unknown token %j',
    async (token) => {
      const { kit } = await loggedIn();

      await expect(kit.refreshSession.execute(token)).rejects.toBeInstanceOf(UnauthenticatedError);
    },
  );
});

describe('Logout', () => {
  it('revokes the session so its refresh token stops working', async () => {
    const { kit, session } = await loggedIn();

    await kit.logout.execute(session.refreshToken);

    await expect(kit.refreshSession.execute(session.refreshToken)).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
  });

  it('is idempotent and silent about unknown tokens', async () => {
    const { kit } = await loggedIn();

    await expect(kit.logout.execute('garbage')).resolves.toBeUndefined();
  });
});

describe('EnsureSystemAdmin', () => {
  it('creates the first system admin once', async () => {
    const kit = createIdentityKit();

    await kit.ensureSystemAdmin.execute('root@example.com', 'a-long-password-1');
    await kit.ensureSystemAdmin.execute('root@example.com', 'a-long-password-1');

    const admins = [...kit.repos.users.rows.values()];
    expect(admins).toHaveLength(1);
    expect(admins[0]).toMatchObject({ role: 'SYSTEM_ADMIN', tenantId: null });
  });
});
