/**
 * Optimistic concurrency: the record changed since it was loaded. Not a
 * business error (never shown to API clients): the caller retries with fresh
 * state or skips the work.
 */
export class ConcurrencyConflictError extends Error {
  constructor(what: string) {
    super(`${what} was changed concurrently`);
    this.name = 'ConcurrencyConflictError';
  }
}
