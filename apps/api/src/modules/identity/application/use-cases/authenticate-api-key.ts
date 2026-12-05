import { type ApiKeyAuthenticator } from '../../../../shared/auth/api-key-authenticator.js';
import { type Principal } from '../../../../shared/auth/principal.js';
import { ApiKey } from '../../domain/api-key.js';
import { type ApiKeyRepository, type UserRepository } from '../ports.js';
import { principalOf } from '../support/session-tokens.js';

/** Implements the transport's ApiKeyAuthenticator port: key → owner's current principal. */
export class AuthenticateApiKey implements ApiKeyAuthenticator {
  constructor(
    private readonly apiKeys: ApiKeyRepository,
    private readonly users: UserRepository,
  ) {}

  async authenticate(plaintext: string): Promise<Principal | null> {
    const prefix = ApiKey.prefixOf(plaintext);
    const apiKey = prefix ? await this.apiKeys.findByPrefix(prefix) : null;
    if (!apiKey?.matches(plaintext)) return null;
    const owner = await this.users.findById(apiKey.ownerId);
    return owner ? principalOf(owner) : null;
  }
}
