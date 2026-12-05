import { type Principal } from '../../../../shared/auth/principal.js';
import { type ApiKey } from '../../domain/api-key.js';
import { type ApiKeyRepository } from '../ports.js';

export class ListApiKeys {
  constructor(private readonly apiKeys: ApiKeyRepository) {}

  execute(actor: Principal): Promise<ApiKey[]> {
    return this.apiKeys.listByOwner(actor.userId);
  }
}
