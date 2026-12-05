/**
 * Architecture rules of the modular monolith, enforced in CI with
 * dependency-cruiser (`pnpm lint:arch`) and covered by dependency-rules.spec.ts.
 *
 * Goal: every module under src/modules/<name> can be lifted into its own
 * service without untangling imports. Modules talk to each other only through
 * a module's public index.ts (ports/facades, contracts) or through events.
 */
const FRAMEWORKS = '(@nestjs|@prisma|prisma|graphql|@apollo|pulsar-client|mqtt|ioredis|zod)';

module.exports.forbidden = [
  {
    name: 'no-cross-module-internals',
    comment:
      "A module may only import another module through that module's index.ts. " +
      'Reaching into domain/application/infrastructure of another module couples them.',
    severity: 'error',
    from: { path: '^src/modules/([^/]+)/' },
    to: {
      path: '^src/modules/[^/]+/',
      pathNot: ['^src/modules/$1/', '^src/modules/[^/]+/index\\.ts$'],
    },
  },
  {
    name: 'domain-is-framework-free',
    comment: 'Domain code is plain TypeScript: no framework, ORM, transport or validation library.',
    severity: 'error',
    from: { path: '^src/modules/[^/]+/domain/' },
    to: { path: `(^|/node_modules/)${FRAMEWORKS}(/|$)` },
  },
  {
    name: 'application-is-framework-free',
    comment:
      'Use cases are plain classes that depend on ports. Wiring them into Nest (DI tokens, ' +
      'providers) happens in <module>.module.ts, so the framework stays at the edge.',
    severity: 'error',
    from: { path: '^src/modules/[^/]+/application/' },
    to: { path: `(^|/node_modules/)${FRAMEWORKS}(/|$)` },
  },
  {
    name: 'domain-depends-on-nothing-outward',
    comment: 'The domain layer must not depend on application, infrastructure or presentation.',
    severity: 'error',
    from: { path: '^src/modules/([^/]+)/domain/' },
    to: { path: '^src/modules/$1/(application|infrastructure|presentation)/' },
  },
  {
    name: 'application-not-to-infrastructure',
    comment: 'Use cases depend on ports (interfaces); adapters are bound in the composition root.',
    severity: 'error',
    from: { path: '^src/modules/([^/]+)/application/' },
    to: { path: '^src/modules/$1/(infrastructure|presentation)/' },
  },
  {
    name: 'shared-kernel-is-business-free',
    comment: 'src/shared holds technical building blocks only; it must not know business modules.',
    severity: 'error',
    from: { path: '^src/shared/' },
    to: { path: '^src/(modules|platform|bootstrap)/' },
  },
  {
    name: 'platform-is-business-free',
    comment: 'src/platform (HTTP/GraphQL transport, health, throttling) must not know business modules.',
    severity: 'error',
    from: { path: '^src/platform/' },
    to: { path: '^src/(modules|bootstrap)/' },
  },
  {
    name: 'use-cases-are-independent',
    comment:
      'A use case never imports another use case. Logic shared by several use cases lives in ' +
      'application/support/ (or in the domain, when it is a business concept).',
    severity: 'error',
    from: {
      path: '^src/modules/([^/]+)/application/use-cases/',
      pathNot: '\\.(int-)?spec\\.ts$',
    },
    to: { path: '^src/modules/$1/application/use-cases/' },
  },
  {
    name: 'contracts-are-self-contained',
    comment:
      'Event contracts (src/contracts) are shared by producers and consumers. They depend on ' +
      'nothing else in the code base, so they can become a package of their own unchanged.',
    severity: 'error',
    from: { path: '^src/contracts/' },
    to: { path: '^src/', pathNot: '^src/contracts/' },
  },
  {
    name: 'no-circular',
    comment: 'Circular dependencies make modules impossible to separate.',
    severity: 'error',
    from: {},
    to: { circular: true },
  },
];

/**
 * Resolution for an ESM + TypeScript code base (imports end in `.js` but point
 * at `.ts` files; dependency-cruiser maps those itself for TypeScript sources).
 */
module.exports.enhancedResolveOptions = {
  exportsFields: ['exports'],
  conditionNames: ['import', 'require', 'node', 'default', 'types'],
  extensions: ['.ts', '.js', '.mjs', '.cjs', '.json'],
};
