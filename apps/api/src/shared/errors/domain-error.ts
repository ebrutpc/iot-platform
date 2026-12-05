/**
 * Errors that business code throws on purpose. Each kind has a stable,
 * transport-neutral code; the GraphQL layer turns it into `extensions.code`
 * (an HTTP or gRPC adapter would map the same codes to its own statuses).
 *
 * Anything that is not a DomainError is treated as a bug and never shown to clients.
 */
export type DomainErrorCode =
  'NOT_FOUND' | 'FORBIDDEN' | 'UNAUTHENTICATED' | 'BAD_USER_INPUT' | 'CONFLICT';

export abstract class DomainError extends Error {
  abstract readonly code: DomainErrorCode;

  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/** The resource does not exist, or the caller may not know it exists. */
export class NotFoundError extends DomainError {
  readonly code = 'NOT_FOUND';
}

/** The caller is known but not allowed to do this. */
export class ForbiddenError extends DomainError {
  readonly code = 'FORBIDDEN';
}

/** The caller is not (or no longer) signed in. */
export class UnauthenticatedError extends DomainError {
  readonly code = 'UNAUTHENTICATED';
}

/** The input breaks a rule (format, range, invariant). */
export class ValidationError extends DomainError {
  readonly code = 'BAD_USER_INPUT';
}

/** The request conflicts with the current state (e.g. a unique value is taken). */
export class ConflictError extends DomainError {
  readonly code = 'CONFLICT';
}
