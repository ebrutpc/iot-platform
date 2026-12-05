import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import { Global, Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { join } from 'path';
import { AccessTokenVerifier } from '../../shared/auth/access-token-verifier.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/app-config.js';
import { depthLimitRule } from './depth-limit.rule.js';
import { formatGraphqlError } from './format-error.js';
import { GraphqlPubSub } from './pubsub.js';
import { authenticateConnection, graphqlContext } from './subscription-auth.js';
import { SystemResolver } from './system.resolver.js';

/**
 * GraphQL transport: Apollo on top of the NodeAdapter (the Apollo driver uses
 * its Express 5 integration, which NodeAdapter's request/response objects
 * support), code-first schema, and graphql-ws subscriptions on the same path.
 */
@Global()
@Module({
  imports: [
    GraphQLModule.forRootAsync<ApolloDriverConfig>({
      driver: ApolloDriver,
      inject: [APP_CONFIG, AccessTokenVerifier],
      useFactory: (config: AppConfig, verifier: AccessTokenVerifier): ApolloDriverConfig => ({
        path: '/graphql',
        autoSchemaFile: config.nodeEnv === 'test' ? true : join(process.cwd(), 'schema.gql'),
        sortSchema: true,
        introspection: config.graphql.introspection,
        graphiql: config.nodeEnv === 'development',
        formatError: formatGraphqlError,
        // Stack traces are logged, never sent (see formatGraphqlError).
        includeStacktraceInErrorResponses: false,
        validationRules: [depthLimitRule(config.graphql.maxDepth)],
        subscriptions: {
          'graphql-ws': { path: '/graphql', onConnect: authenticateConnection(verifier) },
        },
        context: graphqlContext,
      }),
    }),
  ],
  providers: [GraphqlPubSub, SystemResolver],
  exports: [GraphqlPubSub],
})
export class GraphqlPlatformModule {}
