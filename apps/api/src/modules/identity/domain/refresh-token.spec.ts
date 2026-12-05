import { UnauthenticatedError } from '../../../shared/errors/domain-error.js';
import { RefreshToken } from './refresh-token.js';

const now = new Date('2026-12-05T10:00:00Z');
const ttlMs = 60_000;

describe('RefreshToken', () => {
  it('issues an opaque token whose secret is stored only as a hash', () => {
    const { token, plaintext } = RefreshToken.issue({ userId: 'u-1', now, ttlMs });

    expect(plaintext.startsWith(`${token.id}.`)).toBe(true);
    expect(token.tokenHash).not.toContain(plaintext.split('.')[1]);
    expect(token.familyId).toBe(token.id);
    expect(token.expiresAt).toEqual(new Date(now.getTime() + ttlMs));
  });

  it('parses the id out of a presented token', () => {
    const { token, plaintext } = RefreshToken.issue({ userId: 'u-1', now, ttlMs });

    expect(RefreshToken.idOf(plaintext)).toBe(token.id);
    expect(RefreshToken.idOf('garbage')).toBeNull();
  });

  it('rotates: the presented token is used up and its successor joins the family', () => {
    const { token, plaintext } = RefreshToken.issue({ userId: 'u-1', now, ttlMs });

    const next = token.rotate(plaintext, now, ttlMs);

    expect(token.usedAt).toEqual(now);
    expect(next.token.familyId).toBe(token.familyId);
    expect(next.token.id).not.toBe(token.id);
  });

  it('rejects a wrong secret', () => {
    const { token } = RefreshToken.issue({ userId: 'u-1', now, ttlMs });

    expect(() => token.rotate(`${token.id}.wrong`, now, ttlMs)).toThrow(UnauthenticatedError);
  });

  it('rejects an expired token', () => {
    const { token, plaintext } = RefreshToken.issue({ userId: 'u-1', now, ttlMs });
    const later = new Date(now.getTime() + ttlMs + 1);

    expect(() => token.rotate(plaintext, later, ttlMs)).toThrow(UnauthenticatedError);
  });

  it('flags reuse of an already rotated token, so the caller can revoke the family', () => {
    const { token, plaintext } = RefreshToken.issue({ userId: 'u-1', now, ttlMs });
    token.rotate(plaintext, now, ttlMs);

    expect(token.isReuse(plaintext)).toBe(true);
    expect(() => token.rotate(plaintext, now, ttlMs)).toThrow(UnauthenticatedError);
  });

  it('rejects a revoked token', () => {
    const { token, plaintext } = RefreshToken.issue({ userId: 'u-1', now, ttlMs });

    token.revoke(now);

    expect(() => token.rotate(plaintext, now, ttlMs)).toThrow(UnauthenticatedError);
  });
});
