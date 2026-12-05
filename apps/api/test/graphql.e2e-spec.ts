import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './support/test-app.js';

const gql = (app: INestApplication, query: string, variables?: object) =>
  request(app.getHttpServer()).post('/graphql').send({ query, variables });

describe('GraphQL over HTTP (Apollo on NodeAdapter)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers the ping query', async () => {
    const res = await gql(app, '{ ping }').expect(200);

    expect(res.body).toEqual({ data: { ping: 'pong' } });
  });

  it('rejects an unknown field with a validation error code', async () => {
    const res = await gql(app, '{ doesNotExist }');

    expect(res.body.errors[0].extensions.code).toBe('GRAPHQL_VALIDATION_FAILED');
  });

  it('rejects queries deeper than the configured limit', async () => {
    const deep = await createTestApp({ GRAPHQL_MAX_DEPTH: '1' });
    try {
      const res = await gql(deep, '{ __schema { types { name } } }');

      expect(res.status).toBe(400);
      expect(res.body.errors[0].extensions).toMatchObject({
        code: 'GRAPHQL_VALIDATION_FAILED',
        reason: 'QUERY_TOO_DEEP',
      });
    } finally {
      await deep.close();
    }
  });
});

describe('GraphQL rate limiting', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp({ THROTTLE_LIMIT: '2', THROTTLE_TTL_MS: '60000' });
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns TOO_MANY_REQUESTS once the limit is exceeded', async () => {
    await gql(app, '{ ping }').expect(200);
    await gql(app, '{ ping }').expect(200);
    const res = await gql(app, '{ ping }');

    expect(res.body.errors[0].extensions.code).toBe('TOO_MANY_REQUESTS');
  });
});
