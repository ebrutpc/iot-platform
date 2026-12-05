import { type Principal } from '../../../../shared/auth/principal.js';
import { ApiKey } from '../../domain/api-key.js';
import { type ApiKeyRepository, type Clock } from '../ports.js';

export class CreateApiKey {
  constructor(
    private readonly apiKeys: ApiKeyRepository,
    private readonly clock: Clock,
  ) {}

  /** The plaintext is returned here and never again. */
  async execute(actor: Principal, name: string): Promise<{ apiKey: ApiKey; plaintext: string }> {
    const issued = ApiKey.issue({ ownerId: actor.userId, name, now: this.clock.now() });
    await this.apiKeys.save(issued.apiKey);
    return issued;
  }
}
