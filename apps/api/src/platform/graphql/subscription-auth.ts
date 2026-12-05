import type { AccessTokenVerifier } from '../../shared/auth/access-token-verifier.js';
import type { Principal } from '../../shared/auth/principal.js';

/** What graphql-ws hands to onConnect (only the parts used here). */
export interface ConnectionContext {
  connectionParams?: Readonly<Record<string, unknown>>;
  /** graphql-ws leaves this to the server (here: socket and request, plus the principal). */
  extra: unknown;
}

type ExtraWithPrincipal = { principal?: Principal };

/**
 * graphql-ws onConnect: a WebSocket connection needs a valid access token in
 * its connection parameters (`{ authorization: "Bearer <token>" }`; browsers
 * cannot set headers on a WebSocket). Returning false closes it with 4403
 * Forbidden before any subscription starts. The principal is kept for the
 * connection's operations (see graphqlContext), where the usual guard checks
 * roles. API keys stay an HTTP credential.
 */
export function authenticateConnection(verifier: Pick<AccessTokenVerifier, 'verify'>) {
  return async (ctx: ConnectionContext): Promise<boolean> => {
    const authorization = Object.entries(ctx.connectionParams ?? {}).find(
      ([name]) => name.toLowerCase() === 'authorization',
    )?.[1];
    if (typeof authorization !== 'string' || !authorization.startsWith('Bearer ')) return false;
    try {
      (ctx.extra as ExtraWithPrincipal).principal = await verifier.verify(
        authorization.slice('Bearer '.length).trim(),
      );
      return true;
    } catch {
      return false;
    }
  };
}

/**
 * Context of every GraphQL operation. Queries and mutations get the HTTP
 * request/response; subscriptions get a request-like holder with the
 * connection's principal, so the auth guard reads both the same way (see
 * requestHolder). It must be `req`: Nest's Apollo driver fills a missing
 * `req` with the whole graphql-ws context.
 */
export function graphqlContext(ctx: {
  req?: unknown;
  res?: unknown;
  extra?: unknown;
}): Record<string, unknown> {
  if (ctx.extra) {
    return { req: { headers: {}, principal: (ctx.extra as ExtraWithPrincipal).principal } };
  }
  return { req: ctx.req, res: ctx.res };
}
