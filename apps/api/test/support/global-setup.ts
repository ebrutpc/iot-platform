import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { execFileSync } from 'node:child_process';
import type { StartedTestContainer } from 'testcontainers';
import type { TestProject } from 'vitest/node';
import { startPulsar } from './pulsar.js';

/**
 * Starts one throw-away TimescaleDB and one Pulsar (same images as
 * docker-compose) for the whole integration/e2e run, in parallel, and applies
 * the real migrations. Tests read their URLs with `inject('databaseUrl')` /
 * `inject('pulsarUrl')` and isolate their own data.
 */
let container: StartedPostgreSqlContainer | undefined;
let pulsar: StartedTestContainer | undefined;

export async function setup(project: TestProject): Promise<void> {
  const [database, bus] = await Promise.all([
    new PostgreSqlContainer('timescale/timescaledb:2.32.2-pg16').withDatabase('iot_test').start(),
    startPulsar(),
  ]);
  container = database;
  pulsar = bus.container;
  const databaseUrl = container.getConnectionUri();

  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
    cwd: new URL('../..', import.meta.url).pathname,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: 'pipe',
  });

  project.provide('databaseUrl', databaseUrl);
  project.provide('pulsarUrl', bus.url);
}

export async function teardown(): Promise<void> {
  await Promise.all([container?.stop(), pulsar?.stop()]);
}

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
    pulsarUrl: string;
  }
}
