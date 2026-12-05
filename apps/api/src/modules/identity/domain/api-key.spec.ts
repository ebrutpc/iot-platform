import { ValidationError } from '../../../shared/errors/domain-error.js';
import { ApiKey } from './api-key.js';

const now = new Date('2026-12-05T10:00:00Z');

describe('ApiKey', () => {
  it('issues a key shown once; only its hash is kept', () => {
    const { apiKey, plaintext } = ApiKey.issue({ ownerId: 'u-1', name: 'grafana', now });

    expect(plaintext).toMatch(/^iotk_[a-f0-9]{12}_[A-Za-z0-9_-]{43}$/);
    // The secret is base64url and may itself contain "_", so cut by position, not by "_".
    const secret = plaintext.slice(`iotk_${apiKey.prefix}_`.length);
    expect(plaintext.startsWith(`iotk_${apiKey.prefix}_`)).toBe(true);
    expect(secret).toHaveLength(43);
    expect(apiKey.secretHash).toMatch(/^[a-f0-9]{64}$/);
    expect(apiKey.secretHash).not.toContain(secret);
  });

  it('matches only its own plaintext', () => {
    const { apiKey, plaintext } = ApiKey.issue({ ownerId: 'u-1', name: 'ci', now });
    const other = ApiKey.issue({ ownerId: 'u-1', name: 'ci', now });

    expect(apiKey.matches(plaintext)).toBe(true);
    expect(apiKey.matches(other.plaintext)).toBe(false);
  });

  it('finds the lookup prefix in a presented key', () => {
    expect(ApiKey.prefixOf('iotk_0123456789ab_secret')).toBe('0123456789ab');
    expect(ApiKey.prefixOf('Bearer something')).toBeNull();
  });

  it('stops matching once revoked', () => {
    const { apiKey, plaintext } = ApiKey.issue({ ownerId: 'u-1', name: 'ci', now });

    apiKey.revoke(now);

    expect(apiKey.matches(plaintext)).toBe(false);
    expect(apiKey.revokedAt).toEqual(now);
  });

  it.each(['', 'x'.repeat(61)])('rejects name %j', (name) => {
    expect(() => ApiKey.issue({ ownerId: 'u-1', name, now })).toThrow(ValidationError);
  });
});
