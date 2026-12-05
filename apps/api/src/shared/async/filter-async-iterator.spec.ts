import { filterAsyncIterator } from './filter-async-iterator.js';

/** A source whose values are pushed by the test; records when it is closed. */
function pushSource<T>() {
  const pending: ((r: IteratorResult<T>) => void)[] = [];
  const queued: T[] = [];
  const source = {
    closed: false,
    push(value: T) {
      const waiter = pending.shift();
      if (waiter) waiter({ value, done: false });
      else queued.push(value);
    },
    next(): Promise<IteratorResult<T>> {
      if (source.closed) return Promise.resolve({ value: undefined, done: true });
      if (queued.length) return Promise.resolve({ value: queued.shift()!, done: false });
      return new Promise((resolve) => pending.push(resolve));
    },
    return(): Promise<IteratorResult<T>> {
      source.closed = true;
      pending.splice(0).forEach((resolve) => resolve({ value: undefined, done: true }));
      return Promise.resolve({ value: undefined, done: true });
    },
  };
  return source;
}

describe('filterAsyncIterator', () => {
  it('yields only the values that pass the (async) predicate, in order', async () => {
    const source = pushSource<number>();
    const even = filterAsyncIterator(source, (n) => Promise.resolve(n % 2 === 0));
    [1, 2, 3, 4].forEach((n) => source.push(n));

    expect(await even.next()).toEqual({ value: 2, done: false });
    expect(await even.next()).toEqual({ value: 4, done: false });
  });

  it('closes the source when the consumer stops, even while waiting for a value', async () => {
    const source = pushSource<number>();
    const filtered = filterAsyncIterator(source, () => true);
    const waiting = filtered.next();

    await filtered.return!();

    expect(source.closed).toBe(true);
    expect(await waiting).toEqual({ value: undefined, done: true });
  });

  it('is its own async iterable (what GraphQL subscriptions expect)', () => {
    const filtered = filterAsyncIterator(pushSource<number>(), () => true);

    expect(filtered[Symbol.asyncIterator]()).toBe(filtered);
  });
});
