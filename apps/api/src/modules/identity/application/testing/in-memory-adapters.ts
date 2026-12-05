import type { Principal } from '../../../../shared/auth/principal.js';
import { ConflictError } from '../../../../shared/errors/domain-error.js';
import {
  byPosition,
  decodeCursor,
  isAfter,
  toPage,
  type Page,
  type PageRequest,
} from '../../../../shared/pagination/page.js';
import { ApiKey } from '../../domain/api-key.js';
import type { Email } from '../../domain/email.js';
import { RefreshToken } from '../../domain/refresh-token.js';
import { Tenant } from '../../domain/tenant.js';
import type { UserListScope } from '../../domain/user-access.policy.js';
import { User } from '../../domain/user.js';
import type {
  AccessTokenIssuer,
  ApiKeyRepository,
  Clock,
  PasswordHasher,
  RefreshTokenRepository,
  TenantRepository,
  UserRepository,
} from '../ports.js';

/*
 * In-memory adapters for use-case tests. They store copies (like a database
 * would), so a use case that forgets to call save() fails its test.
 */

const copyTenant = (t: Tenant) =>
  Tenant.restore({ id: t.id, name: t.name, createdAt: t.createdAt });
const copyUser = (u: User) =>
  User.restore({
    id: u.id,
    tenantId: u.tenantId,
    email: u.email,
    displayName: u.displayName,
    role: u.role,
    passwordHash: u.passwordHash,
    createdAt: u.createdAt,
  });
const copyToken = (t: RefreshToken) =>
  RefreshToken.restore({
    id: t.id,
    familyId: t.familyId,
    userId: t.userId,
    tokenHash: t.tokenHash,
    expiresAt: t.expiresAt,
    usedAt: t.usedAt,
    revokedAt: t.revokedAt,
  });
const copyKey = (k: ApiKey) =>
  ApiKey.restore({
    id: k.id,
    ownerId: k.ownerId,
    name: k.name,
    prefix: k.prefix,
    secretHash: k.secretHash,
    createdAt: k.createdAt,
    revokedAt: k.revokedAt,
  });

function paginate<T extends { createdAt: Date; id: string }>(all: T[], page: PageRequest): Page<T> {
  const after = page.after ? decodeCursor(page.after) : null;
  const rows = all.sort(byPosition).filter((item) => !after || isAfter(item, after));
  return toPage(rows.slice(0, page.first + 1), page.first);
}

export class InMemoryTenantRepository implements TenantRepository {
  readonly rows = new Map<string, Tenant>();

  save(tenant: Tenant) {
    this.rows.set(tenant.id, copyTenant(tenant));
    return Promise.resolve();
  }
  findById(id: string) {
    const row = this.rows.get(id);
    return Promise.resolve(row ? copyTenant(row) : null);
  }
  list(page: PageRequest) {
    return Promise.resolve(paginate([...this.rows.values()].map(copyTenant), page));
  }
}

export class InMemoryUserRepository implements UserRepository {
  readonly rows = new Map<string, User>();

  save(user: User) {
    const taken = [...this.rows.values()].some(
      (u) => u.email.equals(user.email) && u.id !== user.id,
    );
    if (taken) return Promise.reject(new ConflictError('A user with this e-mail already exists'));
    this.rows.set(user.id, copyUser(user));
    return Promise.resolve();
  }
  findById(id: string) {
    const row = this.rows.get(id);
    return Promise.resolve(row ? copyUser(row) : null);
  }
  findByIds(ids: string[]) {
    return Promise.resolve(
      ids.flatMap((id) => {
        const row = this.rows.get(id);
        return row ? [copyUser(row)] : [];
      }),
    );
  }
  findByEmail(email: Email) {
    const row = [...this.rows.values()].find((u) => u.email.equals(email));
    return Promise.resolve(row ? copyUser(row) : null);
  }
  list(scope: UserListScope, page: PageRequest) {
    const visible = [...this.rows.values()]
      .filter((u) => scope.tenantId === undefined || u.tenantId === scope.tenantId)
      .filter((u) => scope.includeSystemAdmins || u.role !== 'SYSTEM_ADMIN')
      .map(copyUser);
    return Promise.resolve(paginate(visible, page));
  }
}

export class InMemoryRefreshTokenRepository implements RefreshTokenRepository {
  readonly rows = new Map<string, RefreshToken>();

  save(token: RefreshToken) {
    this.rows.set(token.id, copyToken(token));
    return Promise.resolve();
  }
  findById(id: string) {
    const row = this.rows.get(id);
    return Promise.resolve(row ? copyToken(row) : null);
  }
  consume(used: RefreshToken, successor: RefreshToken) {
    if (this.rows.get(used.id)?.usedAt) return Promise.resolve(false);
    this.rows.set(used.id, copyToken(used));
    this.rows.set(successor.id, copyToken(successor));
    return Promise.resolve(true);
  }
  revokeFamily(familyId: string, at: Date) {
    for (const token of this.rows.values()) if (token.familyId === familyId) token.revoke(at);
    return Promise.resolve();
  }
}

export class InMemoryApiKeyRepository implements ApiKeyRepository {
  readonly rows = new Map<string, ApiKey>();

  save(apiKey: ApiKey) {
    this.rows.set(apiKey.id, copyKey(apiKey));
    return Promise.resolve();
  }
  findById(id: string) {
    const row = this.rows.get(id);
    return Promise.resolve(row ? copyKey(row) : null);
  }
  findByPrefix(prefix: string) {
    const row = [...this.rows.values()].find((k) => k.prefix === prefix);
    return Promise.resolve(row ? copyKey(row) : null);
  }
  listByOwner(ownerId: string) {
    return Promise.resolve(
      [...this.rows.values()]
        .filter((k) => k.ownerId === ownerId)
        .sort(byPosition)
        .map(copyKey),
    );
  }
}

/** Readable fake: the "hash" shows which password it came from. */
export class FakePasswordHasher implements PasswordHasher {
  hash(password: string) {
    return Promise.resolve(`hashed:${password}`);
  }
  verify(hash: string, password: string) {
    return Promise.resolve(hash === `hashed:${password}`);
  }
}

export class FakeAccessTokenIssuer implements AccessTokenIssuer {
  constructor(private readonly clock: Clock) {}

  issue(principal: Principal) {
    return Promise.resolve({
      token: `access:${principal.userId}:${principal.role}:${principal.tenantId ?? '-'}`,
      expiresAt: new Date(this.clock.now().getTime() + 15 * 60_000),
    });
  }
}

export class FixedClock implements Clock {
  constructor(public current = new Date('2026-12-05T10:00:00Z')) {}

  now() {
    return new Date(this.current);
  }
  advance(ms: number) {
    this.current = new Date(this.current.getTime() + ms);
  }
}
