import { createClient, type Client } from 'graphql-ws';
import type { Session, Tokens } from './session';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

export interface Api {
  login(email: string, password: string): Promise<void>;
  logout(): Promise<void>;
  query<T>(query: string, variables?: Record<string, unknown>): Promise<T>;
  /** Starts a GraphQL subscription; returns a function that stops it. */
  subscribe<T>(
    query: string,
    variables: Record<string, unknown>,
    handlers: { next: (data: T) => void; error?: (error: unknown) => void },
  ): () => void;
}

interface Options {
  session: Session;
  fetch?: typeof globalThis.fetch;
  url?: string;
  wsUrl?: string;
}

interface Body<T> {
  data?: T | null;
  errors?: { message: string; extensions?: { code?: string } }[];
}

const TOKENS = 'accessToken refreshToken';

/** A small GraphQL client: queries over fetch, subscriptions over graphql-ws, token refresh. */
export function createApi({
  session,
  fetch = globalThis.fetch.bind(globalThis),
  url = '/graphql',
  wsUrl,
}: Options): Api {
  async function send<T>(query: string, variables: Record<string, unknown>, token?: string) {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ query, variables }),
    });
    return (await response.json()) as Body<T>;
  }

  function unwrap<T>(body: Body<T>): T {
    const error = body.errors?.[0];
    if (error) throw new ApiError(error.message, error.extensions?.code ?? 'INTERNAL_SERVER_ERROR');
    if (!body.data) throw new ApiError('Empty response', 'INTERNAL_SERVER_ERROR');
    return body.data;
  }

  const isExpired = (body: Body<unknown>) =>
    body.errors?.[0]?.extensions?.code === 'UNAUTHENTICATED';

  /** One refresh at a time, shared by every request that hit an expired token. */
  let refreshing: Promise<Tokens | null> | null = null;
  function refresh(): Promise<Tokens | null> {
    const tokens = session.current();
    if (!tokens) return Promise.resolve(null);
    refreshing ??= send<{ refreshToken: Tokens }>(
      `mutation ($t: String!) { refreshToken(refreshToken: $t) { ${TOKENS} } }`,
      { t: tokens.refreshToken },
    )
      .then((body) => (body.data?.refreshToken ? body.data.refreshToken : null))
      .catch(() => null)
      .then((fresh) => {
        if (fresh) session.save(fresh);
        else session.clear();
        return fresh;
      })
      .finally(() => (refreshing = null));
    return refreshing;
  }

  let ws: Client | null = null;
  session.onChange((tokens) => {
    if (!tokens) {
      void ws?.dispose();
      ws = null;
    }
  });

  return {
    async login(email, password) {
      const data = unwrap(
        await send<{ login: Tokens }>(
          `mutation ($input: LoginInput!) { login(input: $input) { ${TOKENS} } }`,
          { input: { email, password } },
        ),
      );
      session.save({ accessToken: data.login.accessToken, refreshToken: data.login.refreshToken });
    },

    async logout() {
      const tokens = session.current();
      session.clear();
      if (tokens) {
        await send(
          'mutation ($t: String!) { logout(refreshToken: $t) }',
          { t: tokens.refreshToken },
          tokens.accessToken,
        ).catch(() => undefined);
      }
    },

    async query<T>(query: string, variables: Record<string, unknown> = {}) {
      let body = await send<T>(query, variables, session.current()?.accessToken);
      if (isExpired(body)) {
        const fresh = await refresh();
        if (!fresh)
          throw new ApiError('Your session has ended. Please sign in again.', 'UNAUTHENTICATED');
        body = await send<T>(query, variables, fresh.accessToken);
      }
      return unwrap(body);
    },

    subscribe<T>(
      query: string,
      variables: Record<string, unknown>,
      handlers: { next: (data: T) => void; error?: (error: unknown) => void },
    ) {
      ws ??= createClient({
        url: wsUrl ?? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${url}`,
        // Read on every (re)connect, so a refreshed token is used.
        connectionParams: () => ({
          authorization: `Bearer ${session.current()?.accessToken ?? ''}`,
        }),
        retryAttempts: Infinity,
        shouldRetry: () => true,
      });
      return ws.subscribe<T>(
        { query, variables },
        {
          next: (result) => {
            if (result.data) handlers.next(result.data);
            else if (result.errors) handlers.error?.(result.errors[0]);
          },
          error: (error) => handlers.error?.(error),
          complete: () => undefined,
        },
      );
    },
  };
}
