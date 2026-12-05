import {
  GraphQLError,
  Kind,
  type ASTVisitor,
  type FragmentDefinitionNode,
  type SelectionSetNode,
  type ValidationContext,
} from 'graphql';

/**
 * Apollo reports every validation-rule error with the standard
 * `GRAPHQL_VALIDATION_FAILED` code (HTTP 400); the specific cause travels in
 * `extensions.reason` so clients can tell it apart.
 */
export const QUERY_TOO_DEEP = 'QUERY_TOO_DEEP';

/**
 * Validation rule that rejects operations nested deeper than `maxDepth`
 * fields. Cheap protection against queries crafted to exhaust the server.
 * Fragment spreads are followed, so they cannot be used to hide depth.
 * Introspection fields are not counted.
 */
export function depthLimitRule(maxDepth: number) {
  return (context: ValidationContext): ASTVisitor => ({
    OperationDefinition(node) {
      const depth = selectionDepth(node.selectionSet, context, new Set());
      if (depth > maxDepth) {
        context.reportError(
          new GraphQLError(`Query depth ${depth} exceeds the maximum of ${maxDepth}.`, {
            nodes: [node],
            extensions: { reason: QUERY_TOO_DEEP, maxDepth },
          }),
        );
      }
    },
  });
}

function selectionDepth(
  selectionSet: SelectionSetNode | undefined,
  context: ValidationContext,
  visitedFragments: Set<string>,
): number {
  if (!selectionSet) return 0;

  let max = 0;
  for (const selection of selectionSet.selections) {
    let depth = 0;
    if (selection.kind === Kind.FIELD) {
      // Introspection (__schema, __type, __typename) is governed by the
      // `introspection` option, not by this rule: GraphiQL's schema query is ~15 deep.
      if (selection.name.value.startsWith('__')) continue;
      depth = 1 + selectionDepth(selection.selectionSet, context, visitedFragments);
    } else if (selection.kind === Kind.INLINE_FRAGMENT) {
      depth = selectionDepth(selection.selectionSet, context, visitedFragments);
    } else if (selection.kind === Kind.FRAGMENT_SPREAD) {
      const name = selection.name.value;
      if (visitedFragments.has(name)) continue; // cycles are reported by a built-in rule
      const fragment: FragmentDefinitionNode | null | undefined = context.getFragment(name);
      depth = selectionDepth(fragment?.selectionSet, context, new Set(visitedFragments).add(name));
    }
    max = Math.max(max, depth);
  }
  return max;
}
