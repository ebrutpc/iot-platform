import { type DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { APP_CONFIG, type AppConfig } from '../shared/config/app-config.js';
import { GraphqlPlatformModule } from '../platform/graphql/graphql-platform.module.js';
import { HealthController } from '../platform/health/health.controller.js';
import { GqlThrottlerGuard } from '../platform/throttling/gql-throttler.guard.js';
import { AuthPlatformModule } from '../platform/auth/auth-platform.module.js';
import { AuthGuard } from '../platform/auth/auth.guard.js';
import { DatabaseModule } from '../platform/database/database.module.js';
import { PulsarModule } from '../platform/messaging/pulsar.module.js';
import { ObservabilityModule } from '../platform/observability/observability.module.js';
import { isStrictRateLimited } from '../platform/throttling/strict-rate-limit.js';
import { AuditModule } from '../modules/audit/index.js';
import { DeviceModule } from '../modules/device/index.js';
import { IdentityModule } from '../modules/identity/index.js';
import { IngestionModule } from '../modules/ingestion/index.js';
import { RealtimeModule } from '../modules/realtime/index.js';
import { TelemetryModule } from '../modules/telemetry/index.js';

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
          throttlers: [
            { name: 'default', ttl: config.throttle.ttlMs, limit: config.throttle.limit },
            // Extra limit for operations marked @StrictRateLimit() (login, token refresh).
            {
              name: 'strict',
              ttl: config.throttle.ttlMs,
              limit: config.auth.loginThrottleLimit,
              skipIf: (context) => !isStrictRateLimited(context),
            },
          ],
        }),
        // First: tracing is set up before the modules that create spans start.
        ObservabilityModule,
        GraphqlPlatformModule,
        AuthPlatformModule,
        DatabaseModule,
        PulsarModule,

        // Business modules
        IdentityModule,
        DeviceModule,
        IngestionModule,
        TelemetryModule,
        RealtimeModule,
        AuditModule,
      ],
      controllers: [HealthController],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        // Guards run in this order: rate limit first (cheap), then authentication.
        { provide: APP_GUARD, useClass: GqlThrottlerGuard },
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
      exports: [APP_CONFIG],
    };
  }
}
