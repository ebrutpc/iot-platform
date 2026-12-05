import type { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { NodeAdapter } from '@nestjs/platform-node';
import { AppModule } from '../../src/bootstrap/app.module.js';
import { configureApp } from '../../src/bootstrap/configure-app.js';
import { loadConfig } from '../../src/shared/config/app-config.js';

/**
 * Boots the real application (same module graph and configuration as main.ts)
 * on the NodeAdapter, optionally with extra test-only modules.
 */
export async function createTestApp(
  env: Record<string, string> = {},
  extraModules: Type[] = [],
): Promise<INestApplication> {
  const config = loadConfig({ NODE_ENV: 'test', ...env });
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config), ...extraModules],
  }).compile();

  const app = moduleRef.createNestApplication(new NodeAdapter(), { logger: false });
  configureApp(app);
  await app.init();
  return app;
}
