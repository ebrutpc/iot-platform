import type { Principal } from '../../../shared/auth/principal.js';
import type { Page, PageRequest } from '../../../shared/pagination/page.js';
import type { ApiKey } from '../domain/api-key.js';
import type { Email } from '../domain/email.js';
import type { RefreshToken } from '../domain/refresh-token.js';
import type { Tenant } from '../domain/tenant.js';
import type { UserListScope } from '../domain/user-access.policy.js';
import type { User } from '../domain/user.js';

/*
 * Ports of the identity module: what the use cases need from the outside world.
 * Adapters live in ../infrastructure and are bound in identity.module.ts.
 * Each port is small on purpose (interface segregation).
 */

export interface TenantRepository {
  save(tenant: Tenant): Promise<void>;
  findById(id: string): Promise<Tenant | null>;
  list(page: PageRequest): Promise<Page<Tenant>>;
}

export interface UserRepository {
  /** Inserts or updates. Throws ConflictError if the e-mail is taken. */
  save(user: User): Promise<void>;
  findById(id: string): Promise<User | null>;
  /** The users among `ids` that exist (in no particular order). */
  findByIds(ids: string[]): Promise<User[]>;
  findByEmail(email: Email): Promise<User | null>;
  list(scope: UserListScope, page: PageRequest): Promise<Page<User>>;
}

export interface RefreshTokenRepository {
  save(token: RefreshToken): Promise<void>;
  findById(id: string): Promise<RefreshToken | null>;
  /**
   * Atomically marks `used` as used and stores its `successor`. Returns false if
   * `used` was already used meanwhile (a concurrent refresh won): the caller
   * treats that as reuse.
   */
  consume(used: RefreshToken, successor: RefreshToken): Promise<boolean>;
  revokeFamily(familyId: string, at: Date): Promise<void>;
}

export interface ApiKeyRepository {
  save(apiKey: ApiKey): Promise<void>;
  findById(id: string): Promise<ApiKey | null>;
  findByPrefix(prefix: string): Promise<ApiKey | null>;
  listByOwner(ownerId: string): Promise<ApiKey[]>;
}

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(hash: string, password: string): Promise<boolean>;
}

export interface AccessTokenIssuer {
  issue(principal: Principal): Promise<{ token: string; expiresAt: Date }>;
}

export interface Clock {
  now(): Date;
}

export interface IdentitySettings {
  refreshTokenTtlMs: number;
}

export const TENANT_REPOSITORY = Symbol('TenantRepository');
export const USER_REPOSITORY = Symbol('UserRepository');
export const REFRESH_TOKEN_REPOSITORY = Symbol('RefreshTokenRepository');
export const API_KEY_REPOSITORY = Symbol('ApiKeyRepository');
export const PASSWORD_HASHER = Symbol('PasswordHasher');
export const ACCESS_TOKEN_ISSUER = Symbol('AccessTokenIssuer');
export const CLOCK = Symbol('Clock');
export const IDENTITY_SETTINGS = Symbol('IdentitySettings');
