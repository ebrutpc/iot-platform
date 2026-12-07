import { schemaFile } from './schema-file.js';

describe('schemaFile', () => {
  it('writes schema.gql in development, where it is committed from', () => {
    expect(schemaFile('development', '/repo/apps/api')).toBe('/repo/apps/api/schema.gql');
  });

  it.each(['test', 'production'] as const)('keeps the schema in memory in %s', (env) => {
    expect(schemaFile(env, '/app')).toBe(true);
  });
});
