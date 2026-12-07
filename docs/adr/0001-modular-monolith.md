# 0001. A modular monolith, with boundaries enforced in CI

Status: accepted

## Context

The platform has six clearly separate concerns: identity, device registry and connectivity,
MQTT ingestion, telemetry storage, live updates, and audit. They scale differently (ingestion
and telemetry with the number of devices, the rest with the number of users). It is built and
run by a small team, and the first deployment is a single environment.

Microservices from day one would buy independent scaling and deployment at the price of
network calls between every pair of modules, distributed debugging, several deployment
pipelines, and data duplication, before any of it is needed.

## Decision

One deployable (`apps/api`) made of independent modules under `src/modules/`:

- A module exposes only its `index.ts`. Other modules import nothing else from it.
- Modules talk through **ports** (synchronous questions such as "may this user see this
  device?") or **events** on Pulsar (facts such as "a reading arrived"), never through each
  other's tables. Every module owns a Postgres schema; there are no joins across schemas.
- Inside a module: `domain` (plain TypeScript), `application` (use cases depending on ports
  only), `infrastructure` (adapters), `presentation` (GraphQL).
- dependency-cruiser checks these rules in CI (`pnpm lint:arch`), and
  `architecture/*.spec.ts` proves each rule catches a planted violation.

## Consequences

- One process to run, debug and deploy; in-process calls are fast and transactional where a
  module needs it.
- The rules are mechanical, so they survive deadlines: a forbidden import fails the build.
- A module can be extracted without rewriting its use cases (see [0006](0006-path-to-microservices.md)).
- All modules share one release cadence and one failure domain until they are split.
