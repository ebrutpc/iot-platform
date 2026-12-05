import { PeriodicTask } from './periodic-task.js';

describe('PeriodicTask', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('runs the task every interval once the application has started', async () => {
    const run = vi.fn(() => Promise.resolve());
    const task = new PeriodicTask('test', 1_000, run);

    task.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(3_500);

    expect(run).toHaveBeenCalledTimes(3);
    await task.beforeApplicationShutdown();
  });

  it('never overlaps runs: the next interval starts when a run finishes', async () => {
    let active = 0;
    let maxActive = 0;
    const run = vi.fn(async () => {
      maxActive = Math.max(maxActive, ++active);
      await new Promise((resolve) => setTimeout(resolve, 2_500));
      active--;
    });
    const task = new PeriodicTask('test', 1_000, run);

    task.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(maxActive).toBe(1);
    expect(run).toHaveBeenCalledTimes(3); // at 1s, 4.5s, 8s
    const stopped = task.beforeApplicationShutdown(); // the third run is still going
    await vi.advanceTimersByTimeAsync(2_500);
    await stopped;
  });

  it('keeps running after a failed run', async () => {
    const run = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error('database down'))
      .mockResolvedValue();
    const task = new PeriodicTask('test', 1_000, run);

    task.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(2_000);

    expect(run).toHaveBeenCalledTimes(2);
    await task.beforeApplicationShutdown();
  });

  it('stops on shutdown, after waiting for the run in progress', async () => {
    let finished = false;
    const run = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      finished = true;
    });
    const task = new PeriodicTask('test', 1_000, run);
    task.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(1_100);

    const stopped = task.beforeApplicationShutdown();
    await vi.advanceTimersByTimeAsync(500);
    await stopped;
    await vi.advanceTimersByTimeAsync(5_000);

    expect(finished).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
