import { defineConfig } from 'vitest/config';

/** Unit tests: fast, no I/O, colocated with the code as *.spec.ts. */
export default defineConfig({
  test: {
    globals: true,
    root: './',
    include: ['src/**/*.spec.ts', 'architecture/**/*.spec.ts'],
    coverage: { include: ['src/**/*.ts'], exclude: ['src/**/*.spec.ts', 'src/main.ts'] },
  },
});
