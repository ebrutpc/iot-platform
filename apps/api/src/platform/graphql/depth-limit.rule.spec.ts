import { buildSchema, getIntrospectionQuery, parse, validate } from 'graphql';
import { depthLimitRule, QUERY_TOO_DEEP } from './depth-limit.rule.js';

const schema = buildSchema(`
  type Node { id: ID!, child: Node }
  type Query { node: Node }
`);

function check(query: string, maxDepth: number) {
  return validate(schema, parse(query), [depthLimitRule(maxDepth)]);
}

describe('depthLimitRule', () => {
  it('accepts an operation within the limit', () => {
    expect(check('{ node { child { id } } }', 3)).toEqual([]);
  });

  it('rejects an operation deeper than the limit', () => {
    const errors = check('{ node { child { child { id } } } }', 3);

    expect(errors).toHaveLength(1);
    expect(errors[0]?.extensions).toMatchObject({ reason: QUERY_TOO_DEEP, maxDepth: 3 });
  });

  it('counts depth hidden inside fragments', () => {
    const errors = check(
      'query { node { ...Deep } } fragment Deep on Node { child { child { id } } }',
      3,
    );

    expect(errors).toHaveLength(1);
  });

  // Introspection is switched on and off by the `introspection` option; the
  // standard introspection query used by GraphiQL and codegen tools is ~15 deep.
  it('does not count introspection fields, so tooling can load the schema', () => {
    expect(check(getIntrospectionQuery(), 8)).toEqual([]);
  });

  it('still limits ordinary fields next to __typename', () => {
    const errors = check('{ __typename node { child { child { __typename id } } } }', 3);

    expect(errors).toHaveLength(1);
  });
});
