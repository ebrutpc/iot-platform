import { Args, ID, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentPrincipal } from '../../../../platform/auth/auth.decorators.js';
import { PageArgs, toConnection } from '../../../../platform/graphql/pagination.js';
import type { Principal, Role } from '../../../../shared/auth/principal.js';
import { ChangeUserRole } from '../../application/use-cases/change-user-role.js';
import { CreateUser } from '../../application/use-cases/create-user.js';
import { GetUser } from '../../application/use-cases/get-user.js';
import { ListUsers } from '../../application/use-cases/list-users.js';
import { UpdateUser } from '../../application/use-cases/update-user.js';
import { CreateUserInput, RoleEnum, UpdateUserInput, UserConnection, UserType } from './types.js';

/** Authorization is decided by UserAccessPolicy in the use cases, not here. */
@Resolver(() => UserType)
export class UserResolver {
  constructor(
    private readonly createUserUseCase: CreateUser,
    private readonly listUsers: ListUsers,
    private readonly getUser: GetUser,
    private readonly updateUserUseCase: UpdateUser,
    private readonly changeUserRoleUseCase: ChangeUserRole,
  ) {}

  @Query(() => UserConnection)
  async users(
    @CurrentPrincipal() actor: Principal,
    @Args() page: PageArgs,
  ): Promise<UserConnection> {
    return toConnection(await this.listUsers.execute(actor, page), (user) => UserType.from(user));
  }

  @Query(() => UserType)
  async user(
    @CurrentPrincipal() actor: Principal,
    @Args('id', { type: () => ID }) id: string,
  ): Promise<UserType> {
    return UserType.from(await this.getUser.execute(actor, id));
  }

  @Mutation(() => UserType)
  async createUser(
    @CurrentPrincipal() actor: Principal,
    @Args('input') input: CreateUserInput,
  ): Promise<UserType> {
    return UserType.from(await this.createUserUseCase.execute(actor, input));
  }

  @Mutation(() => UserType)
  async updateUser(
    @CurrentPrincipal() actor: Principal,
    @Args('id', { type: () => ID }) id: string,
    @Args('input') input: UpdateUserInput,
  ): Promise<UserType> {
    return UserType.from(await this.updateUserUseCase.execute(actor, id, input));
  }

  @Mutation(() => UserType)
  async changeUserRole(
    @CurrentPrincipal() actor: Principal,
    @Args('id', { type: () => ID }) id: string,
    @Args('role', { type: () => RoleEnum }) role: Role,
  ): Promise<UserType> {
    return UserType.from(await this.changeUserRoleUseCase.execute(actor, id, role));
  }
}
