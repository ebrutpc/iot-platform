import { UnauthenticatedError } from '../../../../shared/errors/domain-error.js';
import { RefreshToken } from '../../domain/refresh-token.js';
import {
  type Clock,
  type IdentitySettings,
  type RefreshTokenRepository,
  type UserRepository,
} from '../ports.js';
import { type AuthSession, type SessionTokens } from '../support/session-tokens.js';

export const invalidRefresh = () => new UnauthenticatedError('Invalid or expired refresh token');

export class RefreshSession {
  constructor(
    private readonly refreshTokens: RefreshTokenRepository,
    private readonly users: UserRepository,
    private readonly sessions: SessionTokens,
    private readonly clock: Clock,
    private readonly settings: IdentitySettings,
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
