import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { GraphQLSchemaHost } from '@nestjs/graphql';
import type * as GraphQL from 'graphql';
import { createTestApp } from './support/test-app.js';

// Nest builds the schema with the CommonJS build of graphql; use the same one
// (the ESM build counts as "another realm" and refuses its types).
const { lexicographicSortSchema, printSchema } = createRequire(import.meta.url)(
  'graphql',
) as typeof GraphQL;

/**
 * The committed schema.gql is what clients (and reviewers) read. It is written
 * when the API starts in development; this test fails when the code's schema
 * has moved on and the file was not regenerated.
 */
describe('schema.gql', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('matches the schema the code produces (run the API once to regenerate it)', () => {
    const { schema } = app.get(GraphQLSchemaHost);
    const committed = readFileSync(join(import.meta.dirname, '..', 'schema.gql'), 'utf8');
    const withoutHeader = committed.replace(/^(#.*\n)+\n?/, '');

    expect(withoutHeader.trim()).toBe(printSchema(lexicographicSortSchema(schema)).trim());
  });
});
