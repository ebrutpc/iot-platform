import { RefreshToken } from '../../domain/refresh-token.js';
import { type Clock, type RefreshTokenRepository } from '../ports.js';

export class Logout {
  constructor(
    private readonly refreshTokens: RefreshTokenRepository,
    private readonly clock: Clock,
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
