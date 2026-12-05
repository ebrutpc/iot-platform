import type { INestApplication } from '@nestjs/common';

/** Application-level settings shared by main.ts and the e2e tests. */
export function configureApp(app: INestApplication): void {
  app.enableShutdownHooks();
}
