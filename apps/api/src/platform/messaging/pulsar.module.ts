import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import Pulsar from 'pulsar-client';
import { APP_CONFIG, type AppConfig } from '../../shared/config/app-config.js';

/** DI token for the process-wide Pulsar client (one connection pool per process). */
export const PULSAR_CLIENT = Symbol('PulsarClient');

// Pulsar C++ client log levels (pulsar-client's LogLevel enum).
const WARN = 2;
const ERROR = 3;

export function createPulsarClient(url: string, logger = new Logger('Pulsar')): Pulsar.Client {
  return new Pulsar.Client({
    serviceUrl: url,
    operationTimeoutSeconds: 10,
    connectionTimeoutMs: 5_000,
    // The native client logs to stdout by default; route warnings and errors into the app log.
    log: (level, _file, _line, message) => {
      const severity = Number(level);
      if (severity >= ERROR) logger.error(message);
      else if (severity === WARN) logger.warn(message);
    },
  });
}

/**
 * Event bus connection, shared by the modules that produce or consume events.
 * The client connects lazily: nothing happens until a producer or consumer is created.
 */
@Global()
@Module({
  providers: [
    {
      provide: PULSAR_CLIENT,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => createPulsarClient(config.pulsar.url),
    },
  ],
  exports: [PULSAR_CLIENT],
})
export class PulsarModule implements OnApplicationShutdown {
  constructor(@Inject(PULSAR_CLIENT) private readonly client: Pulsar.Client) {}

  /** Runs after every producer and consumer was closed in an earlier shutdown phase. */
  async onApplicationShutdown(): Promise<void> {
    await this.client.close();
  }
}

/** Full topic name: persistent://<tenant>/<namespace>/<name>. */
export function pulsarTopic(namespace: string, name: string): string {
  return `persistent://${namespace}/${name}`;
}
