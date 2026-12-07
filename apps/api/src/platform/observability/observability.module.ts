import {
  Controller,
  Get,
  Global,
  Header,
  Inject,
  Module,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { SpanExporter } from '@opentelemetry/sdk-trace';
import { APP_CONFIG, type AppConfig } from '../../shared/config/app-config.js';
import { Public } from '../auth/auth.decorators.js';
import { metricsRegistry } from './metrics.js';
import { setupTracing, type Tracing } from './tracing.js';

/** Optional extra span exporter (tests use an in-memory one). */
export const SPAN_EXPORTER = Symbol('SpanExporter');
const TRACING = Symbol('Tracing');

/**
 * Prometheus scrape endpoint. Like /health, an operational endpoint outside
 * GraphQL; meant for the internal network (do not expose it publicly).
 */
@Public()
@SkipThrottle()
@Controller('metrics')
export class MetricsController {
  @Get()
  @Header('content-type', metricsRegistry.contentType)
  metrics(): Promise<string> {
    return metricsRegistry.metrics();
  }
}

/** Tracing lifecycle (set up first, flushed and removed at shutdown) and /metrics. */
@Global()
@Module({
  controllers: [MetricsController],
  providers: [
    { provide: SPAN_EXPORTER, useValue: null },
    {
      provide: TRACING,
      inject: [APP_CONFIG, SPAN_EXPORTER],
      useFactory: (config: AppConfig, exporter: SpanExporter | null): Tracing =>
        setupTracing({
          serviceName: config.observability.serviceName,
          otlpEndpoint: config.observability.otlpEndpoint,
          exporter: exporter ?? undefined,
        }),
    },
  ],
})
export class ObservabilityModule implements OnApplicationShutdown {
  constructor(@Inject(TRACING) private readonly tracing: Tracing) {}

  async onApplicationShutdown(): Promise<void> {
    await this.tracing.shutdown();
  }
}
