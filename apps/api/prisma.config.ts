import { defineConfig } from 'prisma/config';

// Local development: read apps/api/.env if present (deployments set real env vars).
try {
  process.loadEnvFile();
} catch {
  // no .env file
}

/**
 * One Prisma schema folder, one file per module. Every module owns its own
 * Postgres schema (`identity`, `device`, ...) and no table references another
 * module's tables, so a module can move to its own database later (ADR-0006).
 */
export default defineConfig({
  schema: 'prisma/schema',
  migrations: { path: 'prisma/migrations' },
  // `prisma generate` does not connect; migrate commands need DATABASE_URL.
  datasource: { url: process.env.DATABASE_URL ?? '' },
});
