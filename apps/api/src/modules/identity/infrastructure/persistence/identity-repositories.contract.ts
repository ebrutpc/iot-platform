import { ConflictError } from '../../../../shared/errors/domain-error.js';
import type {
  ApiKeyRepository,
  RefreshTokenRepository,
  TenantRepository,
  UserRepository,
} from '../../application/ports.js';
import { ApiKey } from '../../domain/api-key.js';
import { Email } from '../../domain/email.js';
import { RefreshToken } from '../../domain/refresh-token.js';
import { Tenant } from '../../domain/tenant.js';
import { User } from '../../domain/user.js';

export interface IdentityRepositories {
  tenants: TenantRepository;
  users: UserRepository;
  refreshTokens: RefreshTokenRepository;
  apiKeys: ApiKeyRepository;
}

const now = new Date('2026-12-05T10:00:00.000Z');
const ttlMs = 3_600_000;

function userIn(tenantId: string | null, email: string, role: User['role'] = 'USER') {
  return User.register({
    tenantId,
    email: Email.create(email),
    displayName: email.split('@')[0]!,
    role: tenantId === null ? 'SYSTEM_ADMIN' : role,
    passwordHash: 'hash',
  });
}

/**
 * Behaviour every implementation of the identity repositories must have.
 * Runs against the in-memory fakes (unit) and Prisma/Postgres (integration),
 * so use-case tests written against the fakes stay valid in production.
 */
export function describeIdentityRepositories(
  name: string,
  setup: () => Promise<IdentityRepositories>,
): void {
  describe(`identity repositories: ${name}`, () => {
    let repos: IdentityRepositories;
    let tenant: Tenant;

    beforeEach(async () => {
      repos = await setup();
      tenant = Tenant.create('Acme');
      await repos.tenants.save(tenant);
    });

    it('treats ids that are not UUIDs as unknown instead of failing', async () => {
      await expect(repos.tenants.findById('not-a-uuid')).resolves.toBeNull();
      await expect(repos.users.findById('not-a-uuid')).resolves.toBeNull();
      await expect(repos.refreshTokens.findById('abc')).resolves.toBeNull();
      await expect(repos.apiKeys.findById('x')).resolves.toBeNull();
      await expect(repos.users.findByIds(['nope', tenant.id])).resolves.toEqual([]);
    });

    describe('tenants', () => {
      it('round-trips a tenant', async () => {
        const found = await repos.tenants.findById(tenant.id);

        expect(found).toMatchObject({ id: tenant.id, name: 'Acme', createdAt: tenant.createdAt });
        expect(await repos.tenants.findById('00000000-0000-0000-0000-000000000000')).toBeNull();
      });

      it('lists in creation order, page by page', async () => {
        const later = Tenant.restore({
          id: '00000000-0000-4000-8000-000000000001',
          name: 'Globex',
          createdAt: new Date(tenant.createdAt.getTime() + 1000),
        });
        await repos.tenants.save(later);

        const first = await repos.tenants.list({ first: 1 });
        const second = await repos.tenants.list({ first: 1, after: first.endCursor });

        expect(first.items.map((t) => t.name)).toEqual(['Acme']);
        expect(first.hasNextPage).toBe(true);
        expect(second.items.map((t) => t.name)).toEqual(['Globex']);
        expect(second.hasNextPage).toBe(false);
      });
    });

    describe('users', () => {
      it('finds a user by id and by e-mail, and persists changes', async () => {
        const user = userIn(tenant.id, 'ada@acme.io');
        await repos.users.save(user);
        user.rename('Ada L.');
        user.changeRole('COMPANY_ADMIN');
        await repos.users.save(user);

        const byEmail = await repos.users.findByEmail(Email.create('ADA@acme.io'));
        const byId = await repos.users.findById(user.id);

        expect(byEmail?.id).toBe(user.id);
        expect(byId).toMatchObject({
          displayName: 'Ada L.',
          role: 'COMPANY_ADMIN',
          tenantId: tenant.id,
        });
        expect(byId?.email.value).toBe('ada@acme.io');
      });

      it('finds several users by id at once, ignoring unknown ids', async () => {
        const a = userIn(tenant.id, 'a@acme.io');
        const b = userIn(tenant.id, 'b@acme.io');
        await repos.users.save(a);
        await repos.users.save(b);

        const found = await repos.users.findByIds([
          a.id,
          b.id,
          '00000000-0000-4000-8000-0000000000ff',
        ]);

        expect(found.map((u) => u.id).sort()).toEqual([a.id, b.id].sort());
      });

      it('rejects a second user with the same e-mail', async () => {
        await repos.users.save(userIn(tenant.id, 'dup@acme.io'));

        await expect(repos.users.save(userIn(tenant.id, 'dup@acme.io'))).rejects.toBeInstanceOf(
          ConflictError,
        );
      });

      it('lists users within a scope', async () => {
        const other = Tenant.create('Globex');
        await repos.tenants.save(other);
        const admin = userIn(null, 'root@x.io');
        const mine = userIn(tenant.id, 'mine@acme.io');
        const theirs = userIn(other.id, 'theirs@globex.io');
        for (const u of [admin, mine, theirs]) await repos.users.save(u);

        const tenantScope = await repos.users.list(
          { tenantId: tenant.id, includeSystemAdmins: false },
          { first: 10 },
        );
        const everyone = await repos.users.list(
          { tenantId: undefined, includeSystemAdmins: true },
          { first: 10 },
        );
        const noAdmins = await repos.users.list(
          { tenantId: undefined, includeSystemAdmins: false },
          { first: 10 },
        );

        expect(tenantScope.items.map((u) => u.id)).toEqual([mine.id]);
        expect(everyone.items).toHaveLength(3);
        expect(noAdmins.items.map((u) => u.id).sort()).toEqual([mine.id, theirs.id].sort());
      });
    });

    describe('refresh tokens', () => {
      it('consumes a token exactly once', async () => {
        const user = userIn(tenant.id, 'rt@acme.io');
        await repos.users.save(user);
        const { token, plaintext } = RefreshToken.issue({ userId: user.id, now, ttlMs });
        await repos.refreshTokens.save(token);

        // Two requests loaded the same unused token and both rotated it in memory.
        const copyA = (await repos.refreshTokens.findById(token.id))!;
        const copyB = (await repos.refreshTokens.findById(token.id))!;
        const nextA = copyA.rotate(plaintext, now, ttlMs);
        const nextB = copyB.rotate(plaintext, now, ttlMs);

        expect(await repos.refreshTokens.consume(copyA, nextA.token)).toBe(true);
        expect(await repos.refreshTokens.consume(copyB, nextB.token)).toBe(false);
        expect((await repos.refreshTokens.findById(token.id))?.usedAt).toEqual(now);
        expect(await repos.refreshTokens.findById(nextA.token.id)).not.toBeNull();
        expect(await repos.refreshTokens.findById(nextB.token.id)).toBeNull();
      });

      it('revokes a whole family and nothing else', async () => {
        const user = userIn(tenant.id, 'fam@acme.io');
        await repos.users.save(user);
        const a = RefreshToken.issue({ userId: user.id, now, ttlMs });
        const b = RefreshToken.issue({ userId: user.id, now, ttlMs, familyId: a.token.familyId });
        const unrelated = RefreshToken.issue({ userId: user.id, now, ttlMs });
        for (const t of [a, b, unrelated]) await repos.refreshTokens.save(t.token);

        await repos.refreshTokens.revokeFamily(a.token.familyId, now);

        expect((await repos.refreshTokens.findById(a.token.id))?.revokedAt).toEqual(now);
        expect((await repos.refreshTokens.findById(b.token.id))?.revokedAt).toEqual(now);
        expect((await repos.refreshTokens.findById(unrelated.token.id))?.revokedAt).toBeNull();
      });
    });

    describe('API keys', () => {
      it('finds keys by prefix and owner, and persists revocation', async () => {
        const owner = userIn(tenant.id, 'keys@acme.io');
        await repos.users.save(owner);
        const { apiKey, plaintext } = ApiKey.issue({ ownerId: owner.id, name: 'ci', now });
        await repos.apiKeys.save(apiKey);
        apiKey.revoke(now);
        await repos.apiKeys.save(apiKey);

        const byPrefix = await repos.apiKeys.findByPrefix(apiKey.prefix);

        expect(byPrefix?.id).toBe(apiKey.id);
        expect(byPrefix?.revokedAt).toEqual(now);
        expect(byPrefix?.matches(plaintext)).toBe(false);
        expect((await repos.apiKeys.listByOwner(owner.id)).map((k) => k.name)).toEqual(['ci']);
        expect(await repos.apiKeys.findById(apiKey.id)).not.toBeNull();
      });
    });
  });
}
