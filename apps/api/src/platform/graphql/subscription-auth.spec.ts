import type { Principal } from '../../shared/auth/principal.js';
import { UnauthenticatedError } from '../../shared/errors/domain-error.js';
import { authenticateConnection, graphqlContext } from './subscription-auth.js';

const ALICE: Principal = { userId: 'alice', tenantId: 'tenant-a', role: 'USER' };
const verifier = {
  verify: (token: string) =>
    token === 'valid'
      ? Promise.resolve(ALICE)
      : Promise.reject(new UnauthenticatedError('Invalid or expired access token')),
};

const connection = (connectionParams?: Record<string, unknown>) => ({
  connectionParams,
  extra: {} as { principal?: Principal },
});

describe('authenticateConnection (graphql-ws onConnect)', () => {
  const onConnect = authenticateConnection(verifier);

  it('accepts a connection with a valid access token and remembers who it is', async () => {
    const ctx = connection({ authorization: 'Bearer valid' });

    expect(await onConnect(ctx)).toBe(true);
    expect(ctx.extra.principal).toEqual(ALICE);
  });

  it('reads the token whatever the case of the parameter name', async () => {
    expect(await onConnect(connection({ Authorization: 'Bearer valid' }))).toBe(true);
  });

  it.each([
    ['no parameters', undefined],
    ['no token', {}],
    ['not a bearer token', { authorization: 'valid' }],
    ['an invalid token', { authorization: 'Bearer forged' }],
  ])('refuses a connection with %s', async (_, params) => {
    const ctx = connection(params);

    expect(await onConnect(ctx)).toBe(false);
    expect(ctx.extra.principal).toBeUndefined();
  });
});

describe('graphqlContext', () => {
  it('passes the HTTP request and response on for queries and mutations', () => {
    const req = { headers: {} };
    const res = {};

    expect(graphqlContext({ req, res })).toEqual({ req, res });
  });

  it('gives subscriptions the principal of their connection', () => {
    expect(graphqlContext({ extra: { principal: ALICE } })).toEqual({
      req: { headers: {}, principal: ALICE },
    });
  });
});
