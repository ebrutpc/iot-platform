import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { AppModule } from './bootstrap/app.module.js';
import { JsonLogger } from './platform/observability/json-logger.js';
import { configureApp } from './bootstrap/configure-app.js';
import { loadConfig } from './shared/config/app-config.js';

async function bootstrap(): Promise<void> {
  // Local development reads apps/api/.env; deployments pass real environment variables.
  try {
    process.loadEnvFile();
  } catch {
    // no .env file: rely on the environment
  }
  const config = loadConfig(process.env);
  const app = await NestFactory.create<NestNodeApplication>(
    AppModule.forRoot(config),
    new NodeAdapter(),
    {
      // Structured JSON lines on stdout (collected by the container runtime).
      logger: new JsonLogger({
        level: config.observability.logLevel,
        service: config.observability.serviceName,
      }),
    },
  );
  configureApp(app);
  await app.listen(config.port);
  Logger.log(`API listening on :${config.port} (GraphQL at /graphql)`, 'Bootstrap');
}

void bootstrap();
