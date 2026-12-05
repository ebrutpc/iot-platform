import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentPrincipal, Public } from '../../../../platform/auth/auth.decorators.js';
import { StrictRateLimit } from '../../../../platform/throttling/strict-rate-limit.js';
import type { Principal } from '../../../../shared/auth/principal.js';
import { Login } from '../../application/use-cases/login.js';
import { Logout } from '../../application/use-cases/logout.js';
import { RefreshSession } from '../../application/use-cases/refresh-session.js';
import { GetUser } from '../../application/use-cases/get-user.js';
import { AuthPayload, LoginInput, UserType } from './types.js';

@Resolver()
export class AuthResolver {
  constructor(
    private readonly loginUseCase: Login,
    private readonly refreshSession: RefreshSession,
    private readonly logoutUseCase: Logout,
    private readonly getUser: GetUser,
  ) {}

  @Public()
  @StrictRateLimit()
  @Mutation(() => AuthPayload, { description: 'Signs in with e-mail and password.' })
  login(@Args('input') input: LoginInput): Promise<AuthPayload> {
    return this.loginUseCase.execute(input);
  }

  @Public()
  @StrictRateLimit()
  @Mutation(() => AuthPayload, { description: 'Exchanges a refresh token for a new token pair.' })
  refreshToken(@Args('refreshToken') refreshToken: string): Promise<AuthPayload> {
    return this.refreshSession.execute(refreshToken);
  }

  @Public()
  @Mutation(() => Boolean, { description: 'Ends the session of a refresh token.' })
  async logout(@Args('refreshToken') refreshToken: string): Promise<boolean> {
    await this.logoutUseCase.execute(refreshToken);
    return true;
  }

  @Query(() => UserType, { description: 'The signed-in user.' })
  async me(@CurrentPrincipal() actor: Principal): Promise<UserType> {
    return UserType.from(await this.getUser.execute(actor, actor.userId));
  }
}
