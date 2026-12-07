# 0008. GraphQL, code first, with schema ownership per module

Status: accepted

## Context

Clients (the dashboard, integrations) need devices with their connectivity and readings, users,
logs, analytics, and live updates. Each module owns part of that data.

## Decision

One GraphQL API (`/graphql`), built **code first** with `@nestjs/graphql`. The schema is
generated from TypeScript, committed as `schema.gql`, and checked for drift in CI. Live updates
are GraphQL subscriptions over graphql-ws on the same path; there is no separate REST or
Socket.IO surface (only `GET /health` and `GET /metrics` for operations).

**Each module owns its types.** identity owns `User` and `Tenant`, device owns `Device`, audit
owns `LogEntry`. When a module adds a field to another module's type, it does so with its own
`@ResolveField` using only the id: telemetry resolves `Device.readings` from `device.id`. This is
the shape of Apollo Federation's entity extensions (`@key(fields: "id")`), so each module can
become a subgraph behind a gateway when split.

Safety: query depth limit, rate limiting (stricter for `login`), introspection off in
production, error codes in `extensions.code` with internals never exposed.

## Consequences

- One typed contract for every client, with documentation in the schema itself.
- No HTTP caching by URL; clients cache by type and id instead.
- Federation is prepared, not introduced: a gateway is one more service to run, unjustified
  while there is one process.
