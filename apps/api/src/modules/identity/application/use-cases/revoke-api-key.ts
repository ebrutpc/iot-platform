import { type Principal } from '../../../../shared/auth/principal.js';
import { NotFoundError } from '../../../../shared/errors/domain-error.js';
import { type ApiKey } from '../../domain/api-key.js';
import { type ApiKeyRepository, type Clock } from '../ports.js';

export class RevokeApiKey {
  constructor(
    private readonly apiKeys: ApiKeyRepository,
    private readonly clock: Clock,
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
