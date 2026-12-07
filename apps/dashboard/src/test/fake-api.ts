import type { Api } from '../api/client';

/**
 * A scripted Api: answers each query with the first responder whose key the
 * query text contains, and lets tests push subscription events.
 */
export function fakeApi(
  responders: Record<string, (variables: Record<string, unknown>) => unknown>,
) {
  const subscriptions: {
    query: string;
    variables: Record<string, unknown>;
    next: (data: unknown) => void;
  }[] = [];
  const queries: { query: string; variables: Record<string, unknown> }[] = [];
  const api: Api = {
    login: vi.fn(async () => undefined),
    logout: vi.fn(async () => undefined),
    query: vi.fn(async (query: string, variables: Record<string, unknown> = {}) => {
      queries.push({ query, variables });
      const key = Object.keys(responders).find((k) => query.includes(k));
      if (!key) throw new Error(`no responder for ${query}`);
      return responders[key]!(variables);
    }) as Api['query'],
    subscribe: vi.fn(
      (
        query: string,
        variables: Record<string, unknown>,
        handlers: { next: (data: unknown) => void },
      ) => {
        const entry = { query, variables, next: handlers.next };
        subscriptions.push(entry);
        return () => subscriptions.splice(subscriptions.indexOf(entry), 1);
      },
    ) as Api['subscribe'],
  };
  /** Delivers an event to every active subscription whose query contains `key`. */
  const emit = (key: string, data: unknown) =>
    subscriptions.filter((s) => s.query.includes(key)).forEach((s) => s.next(data));
  return { api, emit, queries, subscriptions };
}
