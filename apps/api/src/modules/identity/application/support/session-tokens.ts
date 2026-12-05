import { type Principal } from '../../../../shared/auth/principal.js';
import { RefreshToken } from '../../domain/refresh-token.js';
import { type User } from '../../domain/user.js';
import {
  type AccessTokenIssuer,
  type Clock,
  type IdentitySettings,
  type RefreshTokenRepository,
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

/** Issues the token pair for a user (shared by login and refresh). */
export class SessionTokens {
  constructor(
    private readonly accessTokens: AccessTokenIssuer,
    private readonly refreshTokens: RefreshTokenRepository,
    private readonly clock: Clock,
    private readonly settings: IdentitySettings,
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
