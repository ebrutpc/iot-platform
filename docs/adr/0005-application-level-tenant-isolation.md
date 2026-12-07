# 0005. Tenant isolation in the application; row-level security later

Status: accepted

## Context

Companies (tenants) share one database. A company admin must never see another company's
users, devices, readings or logs. A system admin sees everything and is invisible in tenant
listings.

## Decision

Shared tables with a `tenant_id` column. Isolation is enforced in the application:

- The tenant comes from the verified access token, never from client input (a system admin may
  name a tenant explicitly).
- Every repository method on tenant data takes the tenant id as a required parameter; there is
  no "find by id" without it.
- Access rules are domain policies (`CanManageUser`, `CanViewDevice`, `LogAccessPolicy`) tested
  as plain functions; integration tests prove one tenant cannot read another's data through the
  API.

## Consequences

- Simple to reason about and to test; works with connection pooling as is.
- A missing tenant filter in new code is a data leak. The required parameter and the tests make
  that hard, but not impossible.
- **Next step:** PostgreSQL row-level security as a second line of defence (`SET LOCAL
app.tenant_id` per transaction, policies on every tenant table). It was left out for now
  because it needs a per-request transaction around every query.
