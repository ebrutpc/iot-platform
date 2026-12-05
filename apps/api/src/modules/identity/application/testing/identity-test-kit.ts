import type { Principal, Role } from '../../../../shared/auth/principal.js';
import { Email } from '../../domain/email.js';
import { Tenant } from '../../domain/tenant.js';
import { User } from '../../domain/user.js';
import { AuthenticateApiKey } from '../use-cases/authenticate-api-key.js';
import { CreateApiKey } from '../use-cases/create-api-key.js';
import { ListApiKeys } from '../use-cases/list-api-keys.js';
import { RevokeApiKey } from '../use-cases/revoke-api-key.js';
import { EnsureSystemAdmin } from '../use-cases/ensure-system-admin.js';
import { Login } from '../use-cases/login.js';
import { Logout } from '../use-cases/logout.js';
import { RefreshSession } from '../use-cases/refresh-session.js';
import { SessionTokens } from '../use-cases/session-tokens.js';
import { CreateTenant } from '../use-cases/create-tenant.js';
import { ListTenants } from '../use-cases/list-tenants.js';
import { ChangeUserRole } from '../use-cases/change-user-role.js';
import { CreateUser } from '../use-cases/create-user.js';
import { GetUser } from '../use-cases/get-user.js';
import { ListUsers } from '../use-cases/list-users.js';
import { UpdateUser } from '../use-cases/update-user.js';
import {
  FakeAccessTokenIssuer,
  FakePasswordHasher,
  FixedClock,
  InMemoryApiKeyRepository,
  InMemoryRefreshTokenRepository,
  InMemoryTenantRepository,
  InMemoryUserRepository,
} from './in-memory-adapters.js';

export const REFRESH_TTL_MS = 7 * 24 * 3600_000;

/** Wires every identity use case to in-memory adapters, plus seeding helpers. */
export function createIdentityKit() {
  const clock = new FixedClock();
  const tenants = new InMemoryTenantRepository();
  const users = new InMemoryUserRepository();
  const refreshTokens = new InMemoryRefreshTokenRepository();
  const apiKeys = new InMemoryApiKeyRepository();
  const hasher = new FakePasswordHasher();
  const settings = { refreshTokenTtlMs: REFRESH_TTL_MS };
  const sessions = new SessionTokens(
    new FakeAccessTokenIssuer(clock),
    refreshTokens,
    clock,
    settings,
  );

  return {
    clock,
    repos: { tenants, users, refreshTokens, apiKeys },
    createTenant: new CreateTenant(tenants),
    listTenants: new ListTenants(tenants),
    createUser: new CreateUser(users, tenants, hasher),
    listUsers: new ListUsers(users),
    getUser: new GetUser(users),
    updateUser: new UpdateUser(users),
    changeUserRole: new ChangeUserRole(users),
    login: new Login(users, hasher, sessions),
    refreshSession: new RefreshSession(refreshTokens, users, sessions, clock, settings),
    logout: new Logout(refreshTokens, clock),
    ensureSystemAdmin: new EnsureSystemAdmin(users, hasher),
    createApiKey: new CreateApiKey(apiKeys, clock),
    listApiKeys: new ListApiKeys(apiKeys),
    revokeApiKey: new RevokeApiKey(apiKeys, clock),
    authenticateApiKey: new AuthenticateApiKey(apiKeys, users),

    async seedTenant(name = 'Acme') {
      const tenant = Tenant.create(name);
      await tenants.save(tenant);
      return tenant;
    },

    /** Stores a user (password "correct-horse-battery") and returns it with its principal. */
    async seedUser(
      role: Role,
      tenantId: string | null,
      email = `${role.toLowerCase()}-${Math.random()}@x.io`,
    ) {
      const user = User.register({
        tenantId,
        role,
        email: Email.create(email),
        displayName: role,
        passwordHash: await hasher.hash('correct-horse-battery'),
      });
      await users.save(user);
      const principal: Principal = { userId: user.id, tenantId, role };
      return { user, principal };
    },
  };
}

export type IdentityKit = ReturnType<typeof createIdentityKit>;
