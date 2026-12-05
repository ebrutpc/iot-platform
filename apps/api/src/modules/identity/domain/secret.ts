import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Helpers for high-entropy machine secrets (refresh tokens, API keys).
 * SHA-256 is enough here: unlike passwords, 256 random bits cannot be guessed,
 * so a slow hash (argon2) would only cost latency on every request.
 */
export function randomSecret(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function hashSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

export function secretMatches(secret: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashSecret(secret), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
