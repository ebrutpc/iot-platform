# IoT Platform Backend

Multi-tenant IoT sensor platform: devices publish over **MQTT (TLS)**, readings flow through **Apache Pulsar** into **TimescaleDB**, and clients use a **GraphQL** API with live **subscriptions**.

Built with NestJS 12 on Node's native HTTP adapter (`@nestjs/platform-node`). The code is a **modular monolith**: modules talk only through public ports and events, and the rules for that are checked in CI, so a module can later become its own service.

> Work in progress. Built phase by phase with TDD; architecture docs and ADRs land in `docs/`.

## Quick start

Requirements: Node.js 22+, pnpm (`corepack enable pnpm`), Docker.

```bash
pnpm install

# Infrastructure: TimescaleDB, Redis, Mosquitto (TLS), Pulsar
./infra/mosquitto/setup.sh                       # once: dev CA, broker cert, broker users
docker compose -f infra/docker-compose.yml --env-file infra/.env up -d

# API
pnpm --filter @iot/api start:dev                 # http://localhost:3000/graphql
```

## Checks

| Command | What it does |
|---|---|
| `pnpm test` | Unit tests (Vitest), including the architecture rules |
| `pnpm test:e2e` | Boots the real app: health, GraphQL, depth limit, rate limiting, subscriptions |
| `pnpm lint` | ESLint (type-aware) |
| `pnpm lint:arch` | dependency-cruiser: module boundaries and layering |
| `pnpm typecheck` | TypeScript strict |

## Layout

```
apps/api/
  src/bootstrap/     composition root (which modules run in this process)
  src/platform/      transport concerns: GraphQL, health, throttling
  src/shared/        technical kernel, no business rules
  src/modules/       business modules (identity, device, ingestion, telemetry, realtime, audit)
  architecture/      module-boundary rules + tests that prove they catch violations
infra/               docker compose, Mosquitto config, TLS setup
```

## License

MIT
