import { retryUntilStopped } from './retry.js';

describe('retryUntilStopped', () => {
  it('returns the result of the first successful attempt', async () => {
    const task = vi.fn().mockResolvedValue('done');

    await expect(retryUntilStopped(task, { delaysMs: [1] })).resolves.toBe('done');
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('retries failures with the given delays, repeating the last one', async () => {
    const failures = [new Error('1'), new Error('2'), new Error('3')];
    const task = vi.fn(() => {
      const failure = failures.shift();
      return failure ? Promise.reject(failure) : Promise.resolve('done');
    });
    const onRetry = vi.fn();

    await expect(retryUntilStopped(task, { delaysMs: [1, 2], onRetry })).resolves.toBe('done');

    expect(task).toHaveBeenCalledTimes(4);
    expect(onRetry.mock.calls).toEqual([
      [new Error('1'), 1, 1],
      [new Error('2'), 2, 2],
      [new Error('3'), 3, 2],
    ]);
  });

  it('gives up, without another attempt, once stopped', async () => {
    const stop = new AbortController();
    const task = vi.fn().mockRejectedValue(new Error('broker down'));

    const result = retryUntilStopped(task, {
      delaysMs: [60_000],
      signal: stop.signal,
      onRetry: () => stop.abort(),
    });

    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('does not start when already stopped', async () => {
    const task = vi.fn();

    await expect(
      retryUntilStopped(task, { delaysMs: [1], signal: AbortSignal.abort() }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(task).not.toHaveBeenCalled();
  });
});
