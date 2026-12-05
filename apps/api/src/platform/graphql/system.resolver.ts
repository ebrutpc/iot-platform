import { Query, Resolver } from '@nestjs/graphql';

/** Liveness check through the GraphQL pipeline (driver, guards, validation). */
@Resolver()
export class SystemResolver {
  @Query(() => String, { description: 'Returns "pong". Useful to check the GraphQL endpoint.' })
  ping(): string {
    return 'pong';
  }
}
