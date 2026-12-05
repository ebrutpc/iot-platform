import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../../../shared/errors/domain-error.js';
import { createIdentityKit } from '../testing/identity-test-kit.js';

const newUser = {
  email: 'grace@acme.io',
  displayName: 'Grace',
  role: 'USER' as const,
  password: 'a-long-enough-password',
};

async function setup() {
  const kit = createIdentityKit();
  const acme = await kit.seedTenant('Acme');
  const globex = await kit.seedTenant('Globex');
  const systemAdmin = await kit.seedUser('SYSTEM_ADMIN', null);
  const acmeAdmin = await kit.seedUser('COMPANY_ADMIN', acme.id);
  const acmeUser = await kit.seedUser('USER', acme.id);
  const globexUser = await kit.seedUser('USER', globex.id);
  return { kit, acme, globex, systemAdmin, acmeAdmin, acmeUser, globexUser };
}

describe('CreateUser', () => {
  it('lets a company admin add a user to their own tenant (tenant defaults to theirs)', async () => {
    const { kit, acme, acmeAdmin } = await setup();

    const user = await kit.createUser.execute(acmeAdmin.principal, newUser);

    expect(user.tenantId).toBe(acme.id);
    expect(user.passwordHash).toBe('hashed:a-long-enough-password');
  });

  it('stops a company admin from adding users to another tenant', async () => {
    const { kit, globex, acmeAdmin } = await setup();

    await expect(
      kit.createUser.execute(acmeAdmin.principal, { ...newUser, tenantId: globex.id }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('stops a company admin from creating a system admin', async () => {
    const { kit, acmeAdmin } = await setup();

    await expect(
      kit.createUser.execute(acmeAdmin.principal, { ...newUser, role: 'SYSTEM_ADMIN' }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('lets a system admin create the first company admin of a tenant', async () => {
    const { kit, globex, systemAdmin } = await setup();

    const user = await kit.createUser.execute(systemAdmin.principal, {
      ...newUser,
      role: 'COMPANY_ADMIN',
      tenantId: globex.id,
    });

    expect(user.tenantId).toBe(globex.id);
  });

  it('requires an existing tenant', async () => {
    const { kit, systemAdmin } = await setup();

    await expect(
      kit.createUser.execute(systemAdmin.principal, { ...newUser, tenantId: 'missing' }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('rejects a duplicate e-mail and a short password', async () => {
    const { kit, acmeAdmin } = await setup();
    await kit.createUser.execute(acmeAdmin.principal, newUser);

    await expect(
      kit.createUser.execute(acmeAdmin.principal, { ...newUser, email: 'GRACE@acme.io' }),
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(
      kit.createUser.execute(acmeAdmin.principal, {
        ...newUser,
        email: 'x@acme.io',
        password: 'short',
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('does not let a plain user create users', async () => {
    const { kit, acmeUser } = await setup();

    await expect(kit.createUser.execute(acmeUser.principal, newUser)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });
});

describe('ListUsers', () => {
  it('shows a company admin only their tenant, without system admins', async () => {
    const { kit, acmeAdmin, acmeUser } = await setup();

    const page = await kit.listUsers.execute(acmeAdmin.principal, { first: 50 });

    expect(page.items.map((u) => u.id).sort()).toEqual(
      [acmeAdmin.user.id, acmeUser.user.id].sort(),
    );
  });

  it('shows a system admin everyone', async () => {
    const { kit, systemAdmin } = await setup();

    const page = await kit.listUsers.execute(systemAdmin.principal, { first: 50 });

    expect(page.items).toHaveLength(4);
  });

  it('pages with a cursor', async () => {
    const { kit, systemAdmin } = await setup();

    const first = await kit.listUsers.execute(systemAdmin.principal, { first: 3 });
    const second = await kit.listUsers.execute(systemAdmin.principal, {
      first: 3,
      after: first.endCursor,
    });

    expect(first.hasNextPage).toBe(true);
    expect(second.items).toHaveLength(1);
    expect(second.hasNextPage).toBe(false);
  });

  it('does not let a plain user list users', async () => {
    const { kit, acmeUser } = await setup();

    await expect(kit.listUsers.execute(acmeUser.principal, { first: 10 })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });
});

describe('GetUser', () => {
  it('answers NOT_FOUND for users of another tenant, so their existence does not leak', async () => {
    const { kit, acmeAdmin, globexUser, systemAdmin } = await setup();

    await expect(
      kit.getUser.execute(acmeAdmin.principal, globexUser.user.id),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      kit.getUser.execute(acmeAdmin.principal, systemAdmin.user.id),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('lets anyone read their own profile', async () => {
    const { kit, acmeUser } = await setup();

    const me = await kit.getUser.execute(acmeUser.principal, acmeUser.user.id);

    expect(me.id).toBe(acmeUser.user.id);
  });
});

describe('UpdateUser and ChangeUserRole', () => {
  it('lets a company admin rename and promote users of their tenant', async () => {
    const { kit, acmeAdmin, acmeUser } = await setup();

    await kit.updateUser.execute(acmeAdmin.principal, acmeUser.user.id, { displayName: 'Lin' });
    const promoted = await kit.changeUserRole.execute(
      acmeAdmin.principal,
      acmeUser.user.id,
      'COMPANY_ADMIN',
    );

    expect(promoted.displayName).toBe('Lin');
    expect(promoted.role).toBe('COMPANY_ADMIN');
  });

  it('hides users of other tenants', async () => {
    const { kit, acmeAdmin, globexUser } = await setup();

    await expect(
      kit.updateUser.execute(acmeAdmin.principal, globexUser.user.id, { displayName: 'x' }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('forbids a user from changing their own profile through admin operations', async () => {
    const { kit, acmeUser } = await setup();

    await expect(
      kit.updateUser.execute(acmeUser.principal, acmeUser.user.id, { displayName: 'x' }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('forbids changing your own role (no accidental lock-out or self-promotion)', async () => {
    const { kit, acmeAdmin } = await setup();

    await expect(
      kit.changeUserRole.execute(acmeAdmin.principal, acmeAdmin.user.id, 'USER'),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('forbids a company admin from granting system admin', async () => {
    const { kit, acmeAdmin, acmeUser } = await setup();

    await expect(
      kit.changeUserRole.execute(acmeAdmin.principal, acmeUser.user.id, 'SYSTEM_ADMIN'),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});
