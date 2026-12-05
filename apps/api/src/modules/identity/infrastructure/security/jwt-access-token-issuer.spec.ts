import { AccessTokenVerifier } from '../../../../shared/auth/access-token-verifier.js';
import { FixedClock } from '../../application/testing/in-memory-adapters.js';
import { JwtAccessTokenIssuer } from './jwt-access-token-issuer.js';

const SECRET = 'issuer-test-secret-of-at-least-32-chars';

describe('JwtAccessTokenIssuer', () => {
  it('issues tokens the shared verifier accepts (the cross-module contract)', async () => {
    const issuer = new JwtAccessTokenIssuer(SECRET, 900, { now: () => new Date() });
    const principal = { userId: 'u-1', tenantId: 't-1', role: 'USER' as const };

    const { token } = await issuer.issue(principal);

    await expect(new AccessTokenVerifier(SECRET).verify(token)).resolves.toEqual(principal);
  });

  it('reports the expiry it put in the token', async () => {
    const clock = new FixedClock(new Date('2026-12-05T10:00:00Z'));
    const issuer = new JwtAccessTokenIssuer(SECRET, 900, clock);

    const { token, expiresAt } = await issuer.issue({
      userId: 'u',
      tenantId: null,
      role: 'SYSTEM_ADMIN',
    });
    const payload = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString()) as {
      exp: number;
    };

    expect(expiresAt).toEqual(new Date('2026-12-05T10:15:00Z'));
    expect(payload.exp * 1000).toBe(expiresAt.getTime());
  });
});
