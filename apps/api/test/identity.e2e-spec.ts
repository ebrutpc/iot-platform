import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { inject } from 'vitest';
import { PrismaService } from '../src/platform/database/prisma.service.js';
import { createTestApp } from './support/test-app.js';

const ROOT = { email: 'root@iot.test', password: 'root-password-123' };
const PASSWORD = 'a-long-enough-password';

interface GqlResponse<T = Record<string, any>> {
  data: T | null;
  errors?: { message: string; extensions: { code: string } }[];
}

async function resetIdentity(databaseUrl: string) {
  const prisma = new PrismaService(databaseUrl);
  await prisma.$executeRawUnsafe(
    'TRUNCATE identity.api_keys, identity.refresh_tokens, identity.users, identity.tenants CASCADE',
  );
  await prisma.$disconnect();
}

function client(app: INestApplication) {
  return async <T = Record<string, any>>(
    query: string,
    variables: object = {},
    headers: Record<string, string> = {},
  ): Promise<GqlResponse<T>> => {
    const res = await request(app.getHttpServer())
      .post('/graphql')
      .set(headers)
      .send({ query, variables });
    return res.body as GqlResponse<T>;
  };
}

const LOGIN = `mutation ($input: LoginInput!) {
  login(input: $input) { accessToken accessTokenExpiresAt refreshToken refreshTokenExpiresAt }
}`;

describe('Identity over GraphQL (real database)', () => {
  const databaseUrl = inject('databaseUrl');
  let app: INestApplication;
  let gql: ReturnType<typeof client>;

  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
  async function login(email: string, password = PASSWORD) {
    const res = await gql(LOGIN, { input: { email, password } });
    if (!res.data) throw new Error(JSON.stringify(res.errors));
    return res.data.login as { accessToken: string; refreshToken: string };
  }

  beforeAll(async () => {
    await resetIdentity(databaseUrl);
    app = await createTestApp({
      DATABASE_URL: databaseUrl,
      THROTTLE_LIMIT: '1000',
      LOGIN_THROTTLE_LIMIT: '1000',
      BOOTSTRAP_ADMIN_EMAIL: ROOT.email,
      BOOTSTRAP_ADMIN_PASSWORD: ROOT.password,
    });
    gql = client(app);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('tenant isolation', () => {
    let root: string;
    let acmeAdmin: string;
    const ids: Record<string, string> = {};

    beforeAll(async () => {
      root = (await login(ROOT.email, ROOT.password)).accessToken;

      for (const name of ['Acme', 'Globex']) {
        const res = await gql(
          'mutation ($name: String!) { createTenant(input: { name: $name }) { id name } }',
          { name },
          bearer(root),
        );
        ids[name] = res.data!.createTenant.id;
      }
      for (const [tenant, email] of [
        ['Acme', 'admin@acme.test'],
        ['Globex', 'admin@globex.test'],
      ] as const) {
        const res = await gql(
          `mutation ($input: CreateUserInput!) { createUser(input: $input) { id tenantId role } }`,
          {
            input: {
              tenantId: ids[tenant],
              email,
              displayName: `${tenant} admin`,
              role: 'COMPANY_ADMIN',
              password: PASSWORD,
            },
          },
          bearer(root),
        );
        ids[email] = res.data!.createUser.id;
      }
      acmeAdmin = (await login('admin@acme.test')).accessToken;
    });

    it('lets a company admin create users only in their own tenant', async () => {
      const created = await gql(
        `mutation ($input: CreateUserInput!) { createUser(input: $input) { id tenantId role } }`,
        {
          input: {
            email: 'operator@acme.test',
            displayName: 'Operator',
            role: 'USER',
            password: PASSWORD,
          },
        },
        bearer(acmeAdmin),
      );
      const intoGlobex = await gql(
        `mutation ($input: CreateUserInput!) { createUser(input: $input) { id } }`,
        {
          input: {
            tenantId: ids.Globex,
            email: 'spy@globex.test',
            displayName: 'Spy',
            role: 'USER',
            password: PASSWORD,
          },
        },
        bearer(acmeAdmin),
      );

      expect(created.data!.createUser).toMatchObject({ tenantId: ids.Acme, role: 'USER' });
      expect(intoGlobex.errors![0]!.extensions.code).toBe('FORBIDDEN');
    });

    it('shows a company admin only their tenant’s users, never the system admin', async () => {
      const res = await gql<{ users: { nodes: { email: string; tenantId: string }[] } }>(
        '{ users(first: 50) { nodes { email tenantId } pageInfo { hasNextPage endCursor } } }',
        {},
        bearer(acmeAdmin),
      );

      const emails = res.data!.users.nodes.map((u) => u.email).sort();
      expect(emails).toEqual(['admin@acme.test', 'operator@acme.test']);
    });

    it('answers NOT_FOUND for another tenant’s user and FORBIDDEN for tenant management', async () => {
      const other = await gql(
        'query ($id: ID!) { user(id: $id) { id } }',
        { id: ids['admin@globex.test'] },
        bearer(acmeAdmin),
      );
      const tenants = await gql('{ tenants(first: 10) { nodes { id } } }', {}, bearer(acmeAdmin));

      expect(other.errors![0]!.extensions.code).toBe('NOT_FOUND');
      expect(tenants.errors![0]!.extensions.code).toBe('FORBIDDEN');
    });

    it('lets the system admin see every tenant', async () => {
      const res = await gql<{ tenants: { nodes: { name: string }[] } }>(
        '{ tenants(first: 10) { nodes { name } pageInfo { hasNextPage } } }',
        {},
        bearer(root),
      );

      expect(res.data!.tenants.nodes.map((t) => t.name)).toEqual(['Acme', 'Globex']);
    });

    it('lets a company admin rename and promote users of their tenant', async () => {
      const page = await gql<{ users: { nodes: { id: string; email: string }[] } }>(
        '{ users(first: 50) { nodes { id email } } }',
        {},
        bearer(acmeAdmin),
      );
      const operator = page.data!.users.nodes.find((u) => u.email === 'operator@acme.test')!;

      await gql(
        'mutation ($id: ID!) { updateUser(id: $id, input: { displayName: "Lin" }) { id } }',
        { id: operator.id },
        bearer(acmeAdmin),
      );
      const promoted = await gql(
        'mutation ($id: ID!) { changeUserRole(id: $id, role: COMPANY_ADMIN) { displayName role } }',
        { id: operator.id },
        bearer(acmeAdmin),
      );

      expect(promoted.data!.changeUserRole).toEqual({ displayName: 'Lin', role: 'COMPANY_ADMIN' });
    });
  });

  describe('sessions', () => {
    it('returns the signed-in user from me', async () => {
      const { accessToken } = await login(ROOT.email, ROOT.password);

      const res = await gql('{ me { email role tenantId } }', {}, bearer(accessToken));

      expect(res.data!.me).toEqual({ email: ROOT.email, role: 'SYSTEM_ADMIN', tenantId: null });
    });

    it('rejects a wrong password without saying which part was wrong', async () => {
      const res = await gql(LOGIN, { input: { email: ROOT.email, password: 'wrong-password-x' } });

      expect(res.errors![0]).toMatchObject({
        message: 'Invalid e-mail or password',
        extensions: { code: 'UNAUTHENTICATED' },
      });
    });

    it('rotates refresh tokens, detects reuse and supports logout', async () => {
      const REFRESH = `mutation ($t: String!) { refreshToken(refreshToken: $t) { accessToken refreshToken } }`;
      const first = await login(ROOT.email, ROOT.password);

      const rotated = await gql(REFRESH, { t: first.refreshToken });
      const replayed = await gql(REFRESH, { t: first.refreshToken });
      const afterReuse = await gql(REFRESH, { t: rotated.data!.refreshToken.refreshToken });

      expect(rotated.data!.refreshToken.refreshToken).not.toBe(first.refreshToken);
      expect(replayed.errors![0]!.extensions.code).toBe('UNAUTHENTICATED');
      expect(afterReuse.errors![0]!.extensions.code).toBe('UNAUTHENTICATED');

      const second = await login(ROOT.email, ROOT.password);
      const loggedOut = await gql('mutation ($t: String!) { logout(refreshToken: $t) }', {
        t: second.refreshToken,
      });
      const afterLogout = await gql(REFRESH, { t: second.refreshToken });

      expect(loggedOut.data).toEqual({ logout: true });
      expect(afterLogout.errors![0]!.extensions.code).toBe('UNAUTHENTICATED');
    });

    it('reports invalid input as BAD_USER_INPUT', async () => {
      const { accessToken } = await login(ROOT.email, ROOT.password);

      const res = await gql(
        'mutation { createTenant(input: { name: "x" }) { id } }',
        {},
        bearer(accessToken),
      );

      expect(res.errors![0]!.extensions.code).toBe('BAD_USER_INPUT');
    });
  });

  describe('API keys', () => {
    it('authenticates machine clients until the key is revoked', async () => {
      const { accessToken } = await login(ROOT.email, ROOT.password);
      const created = await gql<{ createApiKey: { plaintext: string; apiKey: { id: string } } }>(
        'mutation { createApiKey(name: "grafana") { plaintext apiKey { id name prefix } } }',
        {},
        bearer(accessToken),
      );
      const { plaintext, apiKey } = created.data!.createApiKey;

      const listed = await gql('{ apiKeys { name revokedAt } }', {}, bearer(accessToken));
      const asKey = await gql('{ me { email } }', {}, { 'x-api-key': plaintext });
      await gql(
        'mutation ($id: ID!) { revokeApiKey(id: $id) { revokedAt } }',
        { id: apiKey.id },
        bearer(accessToken),
      );
      const afterRevoke = await gql('{ me { email } }', {}, { 'x-api-key': plaintext });

      expect(listed.data!.apiKeys).toEqual([{ name: 'grafana', revokedAt: null }]);
      expect(asKey.data!.me).toEqual({ email: ROOT.email });
      expect(afterRevoke.errors![0]!.extensions.code).toBe('UNAUTHENTICATED');
    });
  });
});

describe('Login rate limit', () => {
  it('slows down password guessing without affecting other operations', async () => {
    const app = await createTestApp({
      DATABASE_URL: inject('databaseUrl'),
      LOGIN_THROTTLE_LIMIT: '2',
    });
    const gql = client(app);
    try {
      const attempt = () => gql(LOGIN, { input: { email: 'x@y.io', password: 'whatever-123' } });

      const codes = [];
      for (let i = 0; i < 3; i++) codes.push((await attempt()).errors![0]!.extensions.code);
      const ping = await gql('{ ping }');

      expect(codes).toEqual(['UNAUTHENTICATED', 'UNAUTHENTICATED', 'TOO_MANY_REQUESTS']);
      expect(ping.data).toEqual({ ping: 'pong' });
    } finally {
      await app.close();
    }
  });
});
