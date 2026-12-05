import { Inject, Injectable } from '@nestjs/common';
import type { ApiKeyAuthenticator } from '../../../../shared/auth/api-key-authenticator.js';
import type { Principal } from '../../../../shared/auth/principal.js';
import { NotFoundError } from '../../../../shared/errors/domain-error.js';
import { ApiKey } from '../../domain/api-key.js';
import {
  API_KEY_REPOSITORY,
  CLOCK,
  USER_REPOSITORY,
  type ApiKeyRepository,
  type Clock,
  type UserRepository,
} from '../ports.js';
import { principalOf } from './sessions.js';

@Injectable()
export class CreateApiKey {
  constructor(
    @Inject(API_KEY_REPOSITORY) private readonly apiKeys: ApiKeyRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** The plaintext is returned here and never again. */
  async execute(actor: Principal, name: string): Promise<{ apiKey: ApiKey; plaintext: string }> {
    const issued = ApiKey.issue({ ownerId: actor.userId, name, now: this.clock.now() });
    await this.apiKeys.save(issued.apiKey);
    return issued;
  }
}

@Injectable()
export class ListApiKeys {
  constructor(@Inject(API_KEY_REPOSITORY) private readonly apiKeys: ApiKeyRepository) {}

  execute(actor: Principal): Promise<ApiKey[]> {
    return this.apiKeys.listByOwner(actor.userId);
  }
}

@Injectable()
export class RevokeApiKey {
  constructor(
    @Inject(API_KEY_REPOSITORY) private readonly apiKeys: ApiKeyRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Owners revoke their own keys; a system admin may revoke any key. */
  async execute(actor: Principal, id: string): Promise<ApiKey> {
    const apiKey = await this.apiKeys.findById(id);
    if (!apiKey || (apiKey.ownerId !== actor.userId && actor.role !== 'SYSTEM_ADMIN')) {
      throw new NotFoundError('API key not found');
    }
    apiKey.revoke(this.clock.now());
    await this.apiKeys.save(apiKey);
    return apiKey;
  }
}

/** Implements the transport's ApiKeyAuthenticator port: key → owner's current principal. */
@Injectable()
export class AuthenticateApiKey implements ApiKeyAuthenticator {
  constructor(
    @Inject(API_KEY_REPOSITORY) private readonly apiKeys: ApiKeyRepository,
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
  ) {}

  async authenticate(plaintext: string): Promise<Principal | null> {
    const prefix = ApiKey.prefixOf(plaintext);
    const apiKey = prefix ? await this.apiKeys.findByPrefix(prefix) : null;
    if (!apiKey?.matches(plaintext)) return null;
    const owner = await this.users.findById(apiKey.ownerId);
    return owner ? principalOf(owner) : null;
  }
}
