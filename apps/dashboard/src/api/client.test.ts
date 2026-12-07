import { createApi, ApiError } from './client';
import { createSession } from './session';

type Handler = (
  body: { query: string; variables: Record<string, unknown> },
  auth?: string,
) => object;

function fakeFetch(handler: Handler) {
  const calls: { query: string; auth?: string }[] = [];
  const fetch = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as {
      query: string;
      variables: Record<string, unknown>;
    };
    const auth = (init.headers as Record<string, string>).authorization;
    calls.push({ query: body.query, auth });
    return new Response(JSON.stringify(handler(body, auth)), {
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

const memory = () => {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
};

describe('api client', () => {
  it('logs in, keeps the tokens, and sends the access token', async () => {
    const session = createSession(memory());
    const { fetch, calls } = fakeFetch((body) =>
      body.query.includes('login')
        ? { data: { login: { accessToken: 'a1', refreshToken: 'r1' } } }
        : { data: { me: { id: 'u1' } } },
    );
    const api = createApi({ fetch, session });

    await api.login('admin@example.com', 'pw');
    const data = await api.query<{ me: { id: string } }>('query { me { id } }');

    expect(data.me.id).toBe('u1');
    expect(session.current()).toEqual({ accessToken: 'a1', refreshToken: 'r1' });
    expect(calls[1]!.auth).toBe('Bearer a1');
  });

  it('refreshes an expired access token once and retries', async () => {
    const session = createSession(memory());
    session.save({ accessToken: 'old', refreshToken: 'r1' });
    const { fetch, calls } = fakeFetch((body, auth) => {
      if (body.query.includes('refreshToken')) {
        return { data: { refreshToken: { accessToken: 'new', refreshToken: 'r2' } } };
      }
      return auth === 'Bearer new'
        ? { data: { me: { id: 'u1' } } }
        : { data: null, errors: [{ message: 'expired', extensions: { code: 'UNAUTHENTICATED' } }] };
    });
    const api = createApi({ fetch, session });

    await api.query('query { me { id } }');

    expect(calls).toHaveLength(3);
    expect(session.current()).toEqual({ accessToken: 'new', refreshToken: 'r2' });
  });

  it('ends the session when the refresh fails too', async () => {
    const session = createSession(memory());
    session.save({ accessToken: 'old', refreshToken: 'r1' });
    const { fetch } = fakeFetch(() => ({
      data: null,
      errors: [{ message: 'no', extensions: { code: 'UNAUTHENTICATED' } }],
    }));
    const api = createApi({ fetch, session });

    await expect(api.query('query { me { id } }')).rejects.toBeInstanceOf(ApiError);
    expect(session.current()).toBeNull();
  });

  it('reports GraphQL errors with their code', async () => {
    const session = createSession(memory());
    const { fetch } = fakeFetch(() => ({
      data: null,
      errors: [{ message: 'Device not found', extensions: { code: 'NOT_FOUND' } }],
    }));
    const api = createApi({ fetch, session });

    await expect(api.query('query { device(id: "x") { id } }')).rejects.toMatchObject({
      message: 'Device not found',
      code: 'NOT_FOUND',
    });
  });
});
