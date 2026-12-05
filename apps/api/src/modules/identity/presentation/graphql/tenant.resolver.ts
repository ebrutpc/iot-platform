import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentPrincipal, Roles } from '../../../../platform/auth/auth.decorators.js';
import { PageArgs, toConnection } from '../../../../platform/graphql/pagination.js';
import type { Principal } from '../../../../shared/auth/principal.js';
import { CreateTenant } from '../../application/use-cases/create-tenant.js';
import { ListTenants } from '../../application/use-cases/list-tenants.js';
import { CreateTenantInput, TenantConnection, TenantType } from './types.js';

@Resolver(() => TenantType)
export class TenantResolver {
  constructor(
    private readonly createTenantUseCase: CreateTenant,
    private readonly listTenants: ListTenants,
  ) {}

  @Roles('SYSTEM_ADMIN')
  @Query(() => TenantConnection)
  async tenants(
    @CurrentPrincipal() actor: Principal,
    @Args() page: PageArgs,
  ): Promise<TenantConnection> {
    return toConnection(await this.listTenants.execute(actor, page), (tenant) =>
      TenantType.from(tenant),
    );
  }

  @Roles('SYSTEM_ADMIN')
  @Mutation(() => TenantType)
  async createTenant(
    @CurrentPrincipal() actor: Principal,
    @Args('input') input: CreateTenantInput,
  ): Promise<TenantType> {
    return TenantType.from(await this.createTenantUseCase.execute(actor, input.name));
  }
}
