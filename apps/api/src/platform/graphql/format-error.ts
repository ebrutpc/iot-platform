import type { GraphQLFormattedError } from 'graphql';
import { DomainError } from '../../shared/errors/domain-error.js';

const INTERNAL = 'INTERNAL_SERVER_ERROR';

/**
 * Apollo `formatError`: the single place where errors become client-facing.
 *  - DomainError → its code and message (business code chose that message).
 *  - Errors that already carry a client code (validation, throttling) → unchanged.
 *  - Anything else is a bug: generic message, no internals (stack, SQL, hosts).
 * Stack traces are never sent; they belong in the server log.
 */
export function formatGraphqlError(
  formatted: GraphQLFormattedError,
  error: unknown,
): GraphQLFormattedError {
  const original = rootCause(error);
  const base = {
    ...(formatted.locations && { locations: formatted.locations }),
    ...(formatted.path && { path: formatted.path }),
  };

  if (original instanceof DomainError) {
    return { message: original.message, ...base, extensions: { code: original.code } };
  }

  const { stacktrace, ...extensions } = formatted.extensions ?? {};
  if (extensions.code && extensions.code !== INTERNAL) {
    return { message: formatted.message, ...base, extensions };
  }

  return { message: 'Internal server error', ...base, extensions: { code: INTERNAL } };
}

/**
 * Follows `originalError` links (resolver errors arrive wrapped in a GraphQLError).
 * Deliberately avoids `instanceof GraphQLError`: graphql ships CJS and ESM builds,
 * and an instance from one copy fails `instanceof` against the other.
 */
function rootCause(error: unknown): unknown {
  let current = error;
  while (
    current instanceof Error &&
    !(current instanceof DomainError) &&
    'originalError' in current &&
    current.originalError instanceof Error
  ) {
    current = current.originalError;
  }
  return current;
}
