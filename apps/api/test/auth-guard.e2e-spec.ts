import { Module, type INestApplication } from '@nestjs/common';
import { Query, Resolver } from '@nestjs/graphql';
import { SignJWT } from 'jose';
import request from 'supertest';
import {
  ACCESS_TOKEN_AUDIENCE,
  ACCESS_TOKEN_ISSUER,
} from '../src/shared/auth/access-token-verifier.js';
import {
  API_KEY_AUTHENTICATOR,
  type ApiKeyAuthenticator,
} from '../src/shared/auth/api-key-authenticator.js';
import type { Principal } from '../src/shared/auth/principal.js';
import { CurrentPrincipal, Public, Roles } from '../src/platform/auth/auth.decorators.js';
import { createTestApp, TEST_ENV } from './support/test-app.js';

/** Test-only resolver exercising the global auth guard. */
@Resolver()
class ProbeResolver {
  @Public()
  @Query(() => String)
  openProbe(): string {
    return 'open';
  }

  @Query(() => String)
  whoAmI(@CurrentPrincipal() principal: Principal): string {
    return `${principal.role}:${principal.userId}:${principal.tenantId ?? '-'}`;
  }

  @Roles('SYSTEM_ADMIN')
  @Query(() => String)
  adminProbe(): string {
    return 'admin';
  }
}

const apiKeys: ApiKeyAuthenticator = {
  authenticate: (key) =>
    Promise.resolve(
      key === 'valid-key' ? { userId: 'k-owner', tenantId: 't-9', role: 'USER' } : null,
    ),
};

@Module({ providers: [ProbeResolver] })
class ProbeModule {}

function token(claims: Record<string, unknown>) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(ACCESS_TOKEN_ISSUER)
    .setAudience(ACCESS_TOKEN_AUDIENCE)
    .setExpirationTime('5m')
    .sign(new TextEncoder().encode(TEST_ENV.JWT_SECRET));
}

describe('Authentication and authorization (global guard)', () => {
  let app: INestApplication;
  const gql = (query: string, headers: Record<string, string> = {}) =>
    request(app.getHttpServer()).post('/graphql').set(headers).send({ query });

  beforeAll(async () => {
    app = await createTestApp({}, [ProbeModule], (builder) =>
      builder.overrideProvider(API_KEY_AUTHENTICATOR).useValue(apiKeys),
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('rejects an operation without credentials', async () => {
    const res = await gql('{ whoAmI }');

    expect(res.body.data).toBeNull();
    expect(res.body.errors[0]).toMatchObject({
      message: 'Authentication required',
      extensions: { code: 'UNAUTHENTICATED' },
    });
  });

  it('lets @Public operations, ping and /health through without credentials', async () => {
    expect((await gql('{ openProbe ping }')).body).toEqual({
      data: { openProbe: 'open', ping: 'pong' },
    });
    await request(app.getHttpServer()).get('/health').expect(200);
  });

  it('resolves the principal from a bearer token', async () => {
    const bearer = await token({ sub: 'u-1', tid: 't-1', role: 'COMPANY_ADMIN' });

    const res = await gql('{ whoAmI }', { authorization: `Bearer ${bearer}` });

    expect(res.body).toEqual({ data: { whoAmI: 'COMPANY_ADMIN:u-1:t-1' } });
  });

  it('rejects an invalid bearer token', async () => {
    const res = await gql('{ whoAmI }', { authorization: 'Bearer nope' });

    expect(res.body.errors[0].extensions.code).toBe('UNAUTHENTICATED');
  });

  it('resolves the principal from an API key', async () => {
    const res = await gql('{ whoAmI }', { 'x-api-key': 'valid-key' });

    expect(res.body).toEqual({ data: { whoAmI: 'USER:k-owner:t-9' } });
  });

  it('rejects an unknown API key', async () => {
    const res = await gql('{ whoAmI }', { 'x-api-key': 'stolen' });

    expect(res.body.errors[0].extensions.code).toBe('UNAUTHENTICATED');
  });

  it('enforces @Roles', async () => {
    const user = await token({ sub: 'u-2', tid: 't-1', role: 'USER' });
    const admin = await token({ sub: 'u-0', tid: null, role: 'SYSTEM_ADMIN' });

    const denied = await gql('{ adminProbe }', { authorization: `Bearer ${user}` });
    const allowed = await gql('{ adminProbe }', { authorization: `Bearer ${admin}` });

    expect(denied.body.errors[0].extensions.code).toBe('FORBIDDEN');
    expect(allowed.body).toEqual({ data: { adminProbe: 'admin' } });
  });
});
