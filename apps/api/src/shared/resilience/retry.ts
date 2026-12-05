import { setTimeout as sleep } from 'node:timers/promises';

export interface RetryOptions {
  /** Wait before each retry; the last value repeats for all further retries. */
  readonly delaysMs: readonly [number, ...number[]];
  /** Stops retrying (rejects with an AbortError), e.g. on shutdown. */
  readonly signal?: AbortSignal;
  readonly onRetry?: (error: unknown, attempt: number, delayMs: number) => void;
}

/**
 * Runs `task` until it succeeds or `signal` aborts. Used where giving up is
 * worse than waiting: a message that cannot be forwarded must not be
 * acknowledged, and waiting slows intake down (backpressure) instead of losing data.
 */
export async function retryUntilStopped<T>(
  task: () => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    options.signal?.throwIfAborted();
    try {
      return await task();
    } catch (error) {
      const delayMs = options.delaysMs[Math.min(attempt, options.delaysMs.length) - 1] ?? 0;
      options.onRetry?.(error, attempt, delayMs);
      options.signal?.throwIfAborted();
      await sleep(delayMs, undefined, { signal: options.signal });
    }
  }
}
