import { GraphQLError, type GraphQLFormattedError } from 'graphql';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
  ValidationError,
} from '../../shared/errors/domain-error.js';
import { formatGraphqlError } from './format-error.js';

/** What Apollo hands to formatError: the formatted error plus the thrown value. */
function format(thrown: unknown, path = ['user']) {
  const wrapped = new GraphQLError('ignored', {
    path,
    originalError: thrown instanceof Error ? thrown : undefined,
  });
  const formatted: GraphQLFormattedError = {
    message: thrown instanceof Error ? thrown.message : 'x',
    path,
    extensions: { code: 'INTERNAL_SERVER_ERROR', stacktrace: ['at secret.ts:1'] },
  };
  return formatGraphqlError(formatted, wrapped);
}

describe('formatGraphqlError', () => {
  it.each([
    [new NotFoundError('User not found'), 'NOT_FOUND'],
    [new ForbiddenError('Not allowed'), 'FORBIDDEN'],
    [new UnauthenticatedError('Sign in first'), 'UNAUTHENTICATED'],
    [new ValidationError('Bad email'), 'BAD_USER_INPUT'],
    [new ConflictError('Email taken'), 'CONFLICT'],
  ])('maps %s to its code and keeps the message', (error, code) => {
    const result = format(error);

    expect(result).toEqual({ message: error.message, path: ['user'], extensions: { code } });
  });

  it('hides unexpected errors behind a generic message without internals', () => {
    const result = format(new Error('connect ECONNREFUSED 10.0.0.5:5432'));

    expect(result).toEqual({
      message: 'Internal server error',
      path: ['user'],
      extensions: { code: 'INTERNAL_SERVER_ERROR' },
    });
  });

  it('passes errors that already carry a client-facing code through (validation, throttling)', () => {
    const formatted: GraphQLFormattedError = {
      message: 'Too many requests',
      extensions: { code: 'TOO_MANY_REQUESTS', retryAfterSeconds: 10, stacktrace: ['x'] },
    };

    expect(formatGraphqlError(formatted, new GraphQLError('Too many requests'))).toEqual({
      message: 'Too many requests',
      extensions: { code: 'TOO_MANY_REQUESTS', retryAfterSeconds: 10 },
    });
  });
});
