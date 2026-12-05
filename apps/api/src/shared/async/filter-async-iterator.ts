/**
 * Wraps an async iterator, passing on only the values `predicate` accepts.
 *
 * Not an async generator on purpose: a generator suspended on `await
 * source.next()` cannot be closed until another value arrives, so an
 * unsubscribed client would hold its source (e.g. a PubSub listener) open.
 * Here `return()` goes straight to the source.
 */
export function filterAsyncIterator<T>(
  source: AsyncIterator<T>,
  predicate: (value: T) => boolean | Promise<boolean>,
): AsyncIterableIterator<T> {
  const iterator: AsyncIterableIterator<T> = {
    async next(): Promise<IteratorResult<T>> {
      for (;;) {
        const result = await source.next();
        if (result.done || (await predicate(result.value))) return result;
      }
    },
    async return(): Promise<IteratorResult<T>> {
      await source.return?.();
      return { value: undefined, done: true };
    },
    [Symbol.asyncIterator]: () => iterator,
  };
  return iterator;
}
