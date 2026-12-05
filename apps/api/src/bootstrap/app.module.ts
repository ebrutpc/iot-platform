import { type DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { APP_CONFIG, type AppConfig } from '../shared/config/app-config.js';
import { GraphqlPlatformModule } from '../platform/graphql/graphql-platform.module.js';
import { HealthController } from '../platform/health/health.controller.js';
import { GqlThrottlerGuard } from '../platform/throttling/gql-throttler.guard.js';

/**
 * Composition root. Business modules are added here as they are built; this is
 * the only place that knows which modules run in this process.
 */
@Module({})
export class AppModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [
        ThrottlerModule.forRoot({
          throttlers: [{ ttl: config.throttle.ttlMs, limit: config.throttle.limit }],
        }),
        GraphqlPlatformModule,
      ],
      controllers: [HealthController],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        { provide: APP_GUARD, useClass: GqlThrottlerGuard },
      ],
      exports: [APP_CONFIG],
    };
  }
}
