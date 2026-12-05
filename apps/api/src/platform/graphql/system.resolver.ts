import { Query, Resolver } from '@nestjs/graphql';
import { Public } from '../auth/auth.decorators.js';

/** Liveness check through the GraphQL pipeline (driver, guards, validation). */
@Resolver()
export class SystemResolver {
  @Public()
  @Query(() => String, { description: 'Returns "pong". Useful to check the GraphQL endpoint.' })
  ping(): string {
    return 'pong';
  }
}
