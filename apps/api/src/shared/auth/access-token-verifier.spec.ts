import { SignJWT } from 'jose';
import { UnauthenticatedError } from '../errors/domain-error.js';
import {
  ACCESS_TOKEN_AUDIENCE,
  ACCESS_TOKEN_ISSUER,
  AccessTokenVerifier,
} from './access-token-verifier.js';

const SECRET = 'a-test-secret-that-is-at-least-32-chars';

function sign(
  claims: Record<string, unknown>,
  {
    secret = SECRET,
    expiresIn = '5m',
    issuer = ACCESS_TOKEN_ISSUER,
    audience = ACCESS_TOKEN_AUDIENCE,
  } = {},
) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(new TextEncoder().encode(secret));
}

describe('AccessTokenVerifier', () => {
  const verifier = new AccessTokenVerifier(SECRET);

  it('returns the principal of a valid token', async () => {
    const token = await sign({ sub: 'u-1', tid: 't-1', role: 'COMPANY_ADMIN' });

    await expect(verifier.verify(token)).resolves.toEqual({
      userId: 'u-1',
      tenantId: 't-1',
      role: 'COMPANY_ADMIN',
    });
  });

  it('accepts a system admin, who belongs to no tenant', async () => {
    const token = await sign({ sub: 'u-0', tid: null, role: 'SYSTEM_ADMIN' });

    await expect(verifier.verify(token)).resolves.toMatchObject({ tenantId: null });
  });

  it.each([
    ['expired', () => sign({ sub: 'u', tid: 't', role: 'USER' }, { expiresIn: '-1s' })],
    [
      'signed with another key',
      () => sign({ sub: 'u', tid: 't', role: 'USER' }, { secret: 'x'.repeat(40) }),
    ],
    [
      'from another issuer',
      () => sign({ sub: 'u', tid: 't', role: 'USER' }, { issuer: 'someone-else' }),
    ],
    [
      'for another audience',
      () => sign({ sub: 'u', tid: 't', role: 'USER' }, { audience: 'other-app' }),
    ],
    ['carrying an unknown role', () => sign({ sub: 'u', tid: 't', role: 'ROOT' })],
    ['missing the subject', () => sign({ tid: 't', role: 'USER' })],
    ['for a non-admin without a tenant', () => sign({ sub: 'u', tid: null, role: 'USER' })],
  ])('rejects a token %s', async (_case, makeToken) => {
    await expect(verifier.verify(await makeToken())).rejects.toBeInstanceOf(UnauthenticatedError);
  });

  it('rejects garbage', async () => {
    await expect(verifier.verify('not-a-jwt')).rejects.toBeInstanceOf(UnauthenticatedError);
  });
});
