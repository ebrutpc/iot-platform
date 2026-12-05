import { randomBytes, randomUUID } from 'node:crypto';
import { boundedName } from './text.js';
import { hashSecret, randomSecret, secretMatches } from './secret.js';

export interface ApiKeyProps {
  id: string;
  /** The key acts as this user (with the user's current role and tenant). */
  ownerId: string;
  name: string;
  /** Public, indexed part of the key used for lookup. */
  prefix: string;
  secretHash: string;
  createdAt: Date;
  revokedAt: Date | null;
}

const FORMAT = /^iotk_([a-f0-9]{12})_[A-Za-z0-9_-]+$/;

/**
 * Long-lived credential for machine clients (`x-api-key: iotk_<prefix>_<secret>`).
 * The plaintext is returned once at creation; only a hash is stored.
 */
export class ApiKey {
  private constructor(private readonly props: ApiKeyProps) {}

  static issue(input: { ownerId: string; name: string; now: Date }) {
    const prefix = randomBytes(6).toString('hex');
    const secret = randomSecret();
    const apiKey = new ApiKey({
      id: randomUUID(),
      ownerId: input.ownerId,
      name: boundedName(input.name, 'API key name', 1, 60),
      prefix,
      secretHash: hashSecret(secret),
      createdAt: input.now,
      revokedAt: null,
    });
    return { apiKey, plaintext: `iotk_${prefix}_${secret}` };
  }

  static restore(props: ApiKeyProps): ApiKey {
    return new ApiKey({ ...props });
  }

  static prefixOf(plaintext: string): string | null {
    return FORMAT.exec(plaintext)?.[1] ?? null;
  }

  matches(plaintext: string): boolean {
    if (this.props.revokedAt || ApiKey.prefixOf(plaintext) !== this.props.prefix) return false;
    const secret = plaintext.slice(`iotk_${this.props.prefix}_`.length);
    return secretMatches(secret, this.props.secretHash);
  }

  revoke(now: Date): void {
    this.props.revokedAt ??= now;
  }

  get id() {
    return this.props.id;
  }
  get ownerId() {
    return this.props.ownerId;
  }
  get name() {
    return this.props.name;
  }
  get prefix() {
    return this.props.prefix;
  }
  get secretHash() {
    return this.props.secretHash;
  }
  get createdAt() {
    return this.props.createdAt;
  }
  get revokedAt() {
    return this.props.revokedAt;
  }
}
