import { randomUUID } from 'node:crypto';
import { UnauthenticatedError } from '../../../shared/errors/domain-error.js';
import { hashSecret, randomSecret, secretMatches } from './secret.js';

export interface RefreshTokenProps {
  id: string;
  /** All tokens descending from one login share a family; reuse revokes the family. */
  familyId: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  revokedAt: Date | null;
}

const INVALID = 'Invalid or expired refresh token';

/**
 * Rotating refresh token. The client holds `<id>.<secret>`; only a hash of the
 * secret is stored. Each refresh uses the token up and issues a successor in
 * the same family. Presenting a used token means it was stolen (or replayed):
 * the caller then revokes the whole family, logging out every copy.
 */
export class RefreshToken {
  private constructor(private readonly props: RefreshTokenProps) {}

  static issue(input: { userId: string; now: Date; ttlMs: number; familyId?: string }) {
    const id = randomUUID();
    const secret = randomSecret();
    const token = new RefreshToken({
      id,
      familyId: input.familyId ?? id,
      userId: input.userId,
      tokenHash: hashSecret(secret),
      expiresAt: new Date(input.now.getTime() + input.ttlMs),
      usedAt: null,
      revokedAt: null,
    });
    return { token, plaintext: `${id}.${secret}` };
  }

  static restore(props: RefreshTokenProps): RefreshToken {
    return new RefreshToken({ ...props });
  }

  /** The id part of a presented token, used to look it up; null if malformed. */
  static idOf(plaintext: string): string | null {
    const [id, secret, ...rest] = plaintext.split('.');
    return id && secret && rest.length === 0 ? id : null;
  }

  /** True when a correct but already used token is presented again. */
  isReuse(plaintext: string): boolean {
    return this.props.usedAt !== null && this.matches(plaintext);
  }

  rotate(plaintext: string, now: Date, ttlMs: number) {
    const usable =
      this.matches(plaintext) &&
      this.props.usedAt === null &&
      this.props.revokedAt === null &&
      now < this.props.expiresAt;
    if (!usable) throw new UnauthenticatedError(INVALID);

    this.props.usedAt = now;
    return RefreshToken.issue({
      userId: this.props.userId,
      now,
      ttlMs,
      familyId: this.props.familyId,
    });
  }

  revoke(now: Date): void {
    this.props.revokedAt ??= now;
  }

  /** True if `plaintext` is this token (whatever its state). */
  matches(plaintext: string): boolean {
    const secret = plaintext.slice(this.props.id.length + 1);
    return plaintext.startsWith(`${this.props.id}.`) && secretMatches(secret, this.props.tokenHash);
  }

  get id() {
    return this.props.id;
  }
  get familyId() {
    return this.props.familyId;
  }
  get userId() {
    return this.props.userId;
  }
  get tokenHash() {
    return this.props.tokenHash;
  }
  get expiresAt() {
    return this.props.expiresAt;
  }
  get usedAt() {
    return this.props.usedAt;
  }
  get revokedAt() {
    return this.props.revokedAt;
  }
}
