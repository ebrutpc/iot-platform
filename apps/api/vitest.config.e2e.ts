import { defineConfig } from 'vitest/config';

/** E2E tests: boot the real Nest application on the NodeAdapter. */
export default defineConfig({
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    testTimeout: 30_000,
    fileParallelism: false,
  },
});
