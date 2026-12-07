# GraphQL API

Endpoint: `POST /graphql` (queries, mutations) and `ws://…/graphql` (subscriptions, graphql-ws).
The full schema with descriptions is [`apps/api/schema.gql`](../apps/api/schema.gql); in
development GraphiQL runs at <http://localhost:3000/graphql>.

Operational endpoints (not GraphQL): `GET /health` (container probe) and `GET /metrics` (Prometheus).

## Authentication

```graphql
mutation {
  login(input: { email: "admin@iot.local", password: "…" }) {
    accessToken
    accessTokenExpiresAt
    refreshToken
  }
}
```

Send `Authorization: Bearer <accessToken>`. When it expires, exchange the refresh token (single
use, rotated every time; reusing an old one revokes the session):

```graphql
mutation {
  refreshToken(refreshToken: "…") {
    accessToken
    refreshToken
  }
}
mutation {
  logout(refreshToken: "…")
}
```

Machine clients can use an API key: `createApiKey(name)` returns the key once; send it as
`x-api-key`. `revokeApiKey(id)` ends it.

Subscriptions authenticate with connection parameters (browsers cannot set WebSocket headers):

```ts
import { createClient } from 'graphql-ws';
const client = createClient({
  url: 'ws://localhost:3000/graphql',
  connectionParams: { authorization: `Bearer ${accessToken}` },
});
```

## Roles

| Role            | Can                                                                                                                    |
| --------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `SYSTEM_ADMIN`  | everything, in every tenant; never listed to other users                                                               |
| `COMPANY_ADMIN` | manage users and devices of their tenant, grant users access to devices, read the tenant's logs and log-view analytics |
| `USER`          | see the devices they were given access to, their readings, live data and logs                                          |

## Errors

Errors carry a code in `extensions.code`: `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`,
`BAD_USER_INPUT`, `CONFLICT`, `QUERY_TOO_DEEP`, `TOO_MANY_REQUESTS`, `INTERNAL_SERVER_ERROR` (details are logged,
never returned).

```json
{
  "errors": [{ "message": "Device not found", "extensions": { "code": "NOT_FOUND" } }],
  "data": null
}
```

## Tenants and users

```graphql
mutation {
  createTenant(input: { name: "Acme Cold Chain" }) {
    id
    name
  }
} # system admin
mutation {
  createUser(
    input: {
      email: "ops@acme.example"
      displayName: "Ops"
      password: "…"
      role: COMPANY_ADMIN
      tenantId: "<tenantId>" # tenantId: system admin only
    }
  ) {
    id
    email
    role
    tenantId
  }
}

query {
  me {
    id
    email
    role
    tenantId
  }
}
query {
  users(first: 20) {
    nodes {
      id
      email
      displayName
      role
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}
mutation {
  changeUserRole(id: "<userId>", role: USER) {
    id
    role
  }
}
```

Lists are cursor paginated: pass `first` and the previous page's `endCursor` as `after`.

## Devices

```graphql
mutation {
  registerDevice(input: { sensorId: "temp_sensor_01", name: "Cold room 1" }) {
    id
  }
}

mutation {
  issueDeviceCredentials(deviceId: "<id>") {
    brokerUrl
    username
    password # password: shown once; issuing again rotates it
    topics {
      telemetry
      heartbeat
      status
    }
  }
}

mutation {
  setDevicePermissions(deviceId: "<id>", userIds: ["<userId>"]) {
    id
    permittedUserIds
  }
}
mutation {
  deactivateDevice(deviceId: "<id>") {
    id
    status
  }
} # broker access revoked
query {
  devices(first: 20) {
    nodes {
      id
      sensorId
      name
      status
      connectivity {
        status
        lastSeenAt
        changedAt
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}
```

### Readings

```graphql
query {
  device(id: "<id>") {
    readings(from: "2026-12-05T00:00:00Z", to: "2026-12-06T00:00:00Z", bucket: HOUR) {
      time
      temperature
      humidity
      samples
    }
  }
}
```

`bucket`: `RAW`, `MINUTE`, `HOUR`, `DAY` (averages). At most 31 days and 10,000 points per call.

## Device protocol (MQTT)

| Topic                                 | Payload                                                                                                                |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `t/<tenantId>/d/<sensorId>/telemetry` | `{"sensor_id":"temp_sensor_01","timestamp":1710772800,"temperature":25.4,"humidity":55.2}` (timestamp in Unix seconds) |
| `t/<tenantId>/d/<sensorId>/heartbeat` | anything                                                                                                               |
| `t/<tenantId>/d/<sensorId>/status`    | `online` / `offline`; register `offline` as the last will                                                              |

TLS on port 8883, username and password from `issueDeviceCredentials`, QoS 1 for telemetry.
Refused readings (bad JSON, missing fields, out of range, from the future, wrong sensor) are
logged with a reason and never stored. The [device simulator](../tools/device-simulator) shows a
complete client.

## Live updates

```graphql
subscription {
  telemetryReceived(deviceId: "<id>") {
    deviceId
    measuredAt
    temperature
    humidity
  }
}
subscription {
  deviceConnectivityChanged {
    deviceId
    status
    previousStatus
    reason
    changedAt
  }
}
```

`deviceConnectivityChanged(deviceId)` follows one device; without it, every device the user may
see. A device the user may not see answers `NOT_FOUND`. Live updates are best effort: what
happened while a client was disconnected is available from `readings` and `connectivity`.

## Logs and analytics

```graphql
query {
  logs(first: 50) {
    nodes {
      occurredAt
      level
      kind
      message
      deviceId
    }
    pageInfo {
      endCursor
      hasNextPage
    }
  }
}
```

Every `logs` call records `{ user_id, timestamp, action: "viewed_logs" }`. Admins review them:

```graphql
query {
  logViews(first: 20) {
    nodes {
      userId
      action
      timestamp
    }
  }
}

query {
  logViewAnalytics(days: 28, timeZone: "Europe/Istanbul") {
    from
    to
    timeZone
    totalViews
    hourly # 24 counts: views per hour of day
    heatmap # 7 × 24: Monday first
    forecast # 24 expected counts for tomorrow (EWMA over complete days)
    peakHours # tomorrow's 3 busiest hours
  }
}
```

A system admin may pass `tenantId` to review one company.
