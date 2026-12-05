import { Inject, Injectable } from '@nestjs/common';
import type { Principal } from '../../../../shared/auth/principal.js';
import { UnauthenticatedError } from '../../../../shared/errors/domain-error.js';
import { Email } from '../../domain/email.js';
import { assertAcceptablePassword } from '../../domain/password-policy.js';
import { RefreshToken } from '../../domain/refresh-token.js';
import { User } from '../../domain/user.js';
import {
  ACCESS_TOKEN_ISSUER,
  CLOCK,
  IDENTITY_SETTINGS,
  PASSWORD_HASHER,
  REFRESH_TOKEN_REPOSITORY,
  USER_REPOSITORY,
  type AccessTokenIssuer,
  type Clock,
  type IdentitySettings,
  type PasswordHasher,
  type RefreshTokenRepository,
  type UserRepository,
} from '../ports.js';

export interface AuthSession {
  accessToken: string;
  accessTokenExpiresAt: Date;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
}

export function principalOf(user: User): Principal {
  return { userId: user.id, tenantId: user.tenantId, role: user.role };
}

const invalidRefresh = () => new UnauthenticatedError('Invalid or expired refresh token');

/** Issues the token pair for a user (shared by login and refresh). */
@Injectable()
export class SessionTokens {
  constructor(
    @Inject(ACCESS_TOKEN_ISSUER) private readonly accessTokens: AccessTokenIssuer,
    @Inject(REFRESH_TOKEN_REPOSITORY) private readonly refreshTokens: RefreshTokenRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(IDENTITY_SETTINGS) private readonly settings: IdentitySettings,
  ) {}

  async start(user: User): Promise<AuthSession> {
    const { token, plaintext } = RefreshToken.issue({
      userId: user.id,
      now: this.clock.now(),
      ttlMs: this.settings.refreshTokenTtlMs,
    });
    await this.refreshTokens.save(token);
    return this.withAccessToken(user, token, plaintext);
  }

  async withAccessToken(
    user: User,
    refresh: RefreshToken,
    plaintext: string,
  ): Promise<AuthSession> {
    const access = await this.accessTokens.issue(principalOf(user));
    return {
      accessToken: access.token,
      accessTokenExpiresAt: access.expiresAt,
      refreshToken: plaintext,
      refreshTokenExpiresAt: refresh.expiresAt,
    };
  }
}

@Injectable()
export class Login {
  private dummyHash?: Promise<string>;

  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    private readonly sessions: SessionTokens,
  ) {}

  async execute(input: { email: string; password: string }): Promise<AuthSession> {
    const user = await this.findUser(input.email);
    // Verify against a dummy hash for unknown users too, so response time does
    // not reveal which e-mail addresses have an account.
    this.dummyHash ??= this.hasher.hash('dummy-password-for-timing');
    const hash = user?.passwordHash ?? (await this.dummyHash);
    const valid = await this.hasher.verify(hash, input.password);

    if (!user || !valid) throw new UnauthenticatedError('Invalid e-mail or password');
    return this.sessions.start(user);
  }

  private async findUser(rawEmail: string): Promise<User | null> {
    try {
      return await this.users.findByEmail(Email.create(rawEmail));
    } catch {
      return null; // malformed e-mail: same answer as an unknown one
    }
  }
}

@Injectable()
export class RefreshSession {
  constructor(
    @Inject(REFRESH_TOKEN_REPOSITORY) private readonly refreshTokens: RefreshTokenRepository,
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    private readonly sessions: SessionTokens,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(IDENTITY_SETTINGS) private readonly settings: IdentitySettings,
  ) {}

  async execute(plaintext: string): Promise<AuthSession> {
    const id = RefreshToken.idOf(plaintext);
    const token = id ? await this.refreshTokens.findById(id) : null;
    if (!token || !token.matches(plaintext)) throw invalidRefresh();

    const now = this.clock.now();
    if (token.isReuse(plaintext)) {
      await this.refreshTokens.revokeFamily(token.familyId, now);
      throw new UnauthenticatedError('Refresh token was already used; please sign in again');
    }

    const successor = token.rotate(plaintext, now, this.settings.refreshTokenTtlMs);
    const user = await this.users.findById(token.userId);
    if (!user) throw invalidRefresh();

    if (!(await this.refreshTokens.consume(token, successor.token))) {
      // A concurrent request rotated it first: same treatment as reuse.
      await this.refreshTokens.revokeFamily(token.familyId, now);
      throw new UnauthenticatedError('Refresh token was already used; please sign in again');
    }
    return this.sessions.withAccessToken(user, successor.token, successor.plaintext);
  }
}

@Injectable()
export class Logout {
  constructor(
    @Inject(REFRESH_TOKEN_REPOSITORY) private readonly refreshTokens: RefreshTokenRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Ends the session the refresh token belongs to. Unknown tokens are ignored. */
  async execute(plaintext: string): Promise<void> {
    const id = RefreshToken.idOf(plaintext);
    const token = id ? await this.refreshTokens.findById(id) : null;
    if (token?.matches(plaintext)) {
      await this.refreshTokens.revokeFamily(token.familyId, this.clock.now());
    }
  }
}

/** Creates the first SYSTEM_ADMIN from configuration if no user has that e-mail yet. */
@Injectable()
export class EnsureSystemAdmin {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
  ) {}

  async execute(rawEmail: string, password: string): Promise<void> {
    const email = Email.create(rawEmail);
    if (await this.users.findByEmail(email)) return;
    assertAcceptablePassword(password);
    const admin = User.register({
      tenantId: null,
      email,
      displayName: 'System Admin',
      role: 'SYSTEM_ADMIN',
      passwordHash: await this.hasher.hash(password),
    });
    await this.users.save(admin);
  }
}
