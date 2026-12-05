import { defineConfig } from 'vitest/config';

/**
 * Integration (src/**\/*.int-spec.ts: adapters against real infrastructure) and
 * E2E (test/**\/*.e2e-spec.ts: the real Nest application on the NodeAdapter).
 * A disposable TimescaleDB is started once per run (Testcontainers; needs Docker).
 */
export default defineConfig({
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts', 'src/**/*.int-spec.ts'],
    globalSetup: ['./test/support/global-setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
