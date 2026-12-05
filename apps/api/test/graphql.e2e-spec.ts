import { Module, type INestApplication } from '@nestjs/common';
import { Field, ObjectType, Query, Resolver } from '@nestjs/graphql';
import { getIntrospectionQuery } from 'graphql';
import request from 'supertest';
import { createTestApp } from './support/test-app.js';

/** Test-only nested type, so an operation can be made deeper than the limit. */
@ObjectType()
class TreeNode {
  @Field()
  name: string;

  @Field(() => TreeNode, { nullable: true })
  child?: TreeNode;
}

@Resolver()
class TreeResolver {
  @Query(() => TreeNode)
  tree(): TreeNode {
    return { name: 'root', child: { name: 'leaf' } };
  }
}

@Module({ providers: [TreeResolver] })
class TreeTestModule {}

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
    const deep = await createTestApp({ GRAPHQL_MAX_DEPTH: '2' }, [TreeTestModule]);
    try {
      const tooDeep = await gql(deep, '{ tree { child { name } } }'); // depth 3

      expect(tooDeep.status).toBe(400);
      expect(tooDeep.body.errors[0].extensions).toMatchObject({
        code: 'GRAPHQL_VALIDATION_FAILED',
        reason: 'QUERY_TOO_DEEP',
      });
      await gql(deep, '{ tree { name } }').expect(200); // depth 2
    } finally {
      await deep.close();
    }
  });

  it('lets tooling (GraphiQL, codegen) load the schema despite the depth limit', async () => {
    const res = await gql(app, getIntrospectionQuery()).expect(200);

    expect(res.body.errors).toBeUndefined();
    expect(res.body.data.__schema.queryType.name).toBe('Query');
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
