import { Args, ID, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentPrincipal, Roles } from '../../../../platform/auth/auth.decorators.js';
import type { Principal } from '../../../../shared/auth/principal.js';
import { CreateApiKey } from '../../application/use-cases/create-api-key.js';
import { ListApiKeys } from '../../application/use-cases/list-api-keys.js';
import { RevokeApiKey } from '../../application/use-cases/revoke-api-key.js';
import { ApiKeyType, CreatedApiKey } from './types.js';

/** API keys act as their owner; only admins may create them. */
@Resolver(() => ApiKeyType)
export class ApiKeyResolver {
  constructor(
    private readonly createApiKeyUseCase: CreateApiKey,
    private readonly listApiKeys: ListApiKeys,
    private readonly revokeApiKeyUseCase: RevokeApiKey,
  ) {}

  @Query(() => [ApiKeyType], { description: "The caller's API keys (never their secrets)." })
  async apiKeys(@CurrentPrincipal() actor: Principal): Promise<ApiKeyType[]> {
    return (await this.listApiKeys.execute(actor)).map((key) => ApiKeyType.from(key));
  }

  @Roles('SYSTEM_ADMIN', 'COMPANY_ADMIN')
  @Mutation(() => CreatedApiKey)
  async createApiKey(
    @CurrentPrincipal() actor: Principal,
    @Args('name') name: string,
  ): Promise<CreatedApiKey> {
    const { apiKey, plaintext } = await this.createApiKeyUseCase.execute(actor, name);
    return { apiKey: ApiKeyType.from(apiKey), plaintext };
  }

  @Mutation(() => ApiKeyType)
  async revokeApiKey(
    @CurrentPrincipal() actor: Principal,
    @Args('id', { type: () => ID }) id: string,
  ): Promise<ApiKeyType> {
    return ApiKeyType.from(await this.revokeApiKeyUseCase.execute(actor, id));
  }
}
