import type { INestApplication, Type } from '@nestjs/common';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import { NodeAdapter } from '@nestjs/platform-node';
import { AppModule } from '../../src/bootstrap/app.module.js';
import { configureApp } from '../../src/bootstrap/configure-app.js';
import { loadConfig } from '../../src/shared/config/app-config.js';

/** Values every test app needs; individual tests override what they exercise. */
export const TEST_ENV = {
  NODE_ENV: 'test',
  // Not connected to unless a test uses the database (see test/support/database.ts).
  DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:1/unused',
  JWT_SECRET: 'e2e-test-secret-with-at-least-32-chars',
  // Never contacted: tests that touch the broker start their own (test/support/mosquitto.ts).
  MQTT_URL: 'mqtt://127.0.0.1:1',
  MQTT_PROVISIONER_PASSWORD: 'unused',
  MQTT_INGESTION_PASSWORD: 'unused',
  // Never contacted unless a test publishes (producers are created on first use).
  PULSAR_URL: 'pulsar://127.0.0.1:1',
} as const;

/**
 * Boots the real application (same module graph and configuration as main.ts)
 * on the NodeAdapter, optionally with extra test-only modules and provider overrides.
 */
export async function createTestApp(
  env: Record<string, string> = {},
  extraModules: Type[] = [],
  customize: (builder: TestingModuleBuilder) => TestingModuleBuilder = (builder) => builder,
): Promise<INestApplication> {
  const config = loadConfig({ ...TEST_ENV, ...env });
  const moduleRef = await customize(
    Test.createTestingModule({ imports: [AppModule.forRoot(config), ...extraModules] }),
  ).compile();

  const app = moduleRef.createNestApplication(new NodeAdapter(), { logger: false });
  configureApp(app);
  await app.init();
  return app;
}
