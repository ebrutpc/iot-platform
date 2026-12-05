const { forbidden, enhancedResolveOptions } = require('./architecture/dependency-rules.cjs');

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    ...forbidden,
    {
      name: 'not-to-unresolvable',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: 'no-dev-deps-in-production-code',
      severity: 'error',
      // Test code colocated in src: unit/integration specs, contract suites, in-memory fakes.
      from: { path: '^src/', pathNot: ['\\.(int-)?spec\\.ts$', '\\.contract\\.ts$', '/testing/'] },
      to: { dependencyTypes: ['npm-dev'] },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    // Generated Prisma client: not ours to lay out.
    exclude: { path: '^src/platform/database/generated/' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    enhancedResolveOptions,
  },
};
