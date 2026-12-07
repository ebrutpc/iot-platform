import { appendLive } from './live-buffer';

const reading = (second: number, temperature = 20) => ({
  measuredAt: new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString(),
  temperature,
  humidity: 50,
});

describe('appendLive', () => {
  it('keeps the newest readings, oldest first', () => {
    let buffer = [reading(1), reading(2)];
    buffer = appendLive(buffer, reading(3), 2);
    expect(buffer.map((r) => r.measuredAt)).toEqual([reading(2).measuredAt, reading(3).measuredAt]);
  });

  it('puts a late reading in its place', () => {
    const buffer = appendLive([reading(1), reading(3)], reading(2), 10);
    expect(buffer.map((r) => r.measuredAt)).toEqual([1, 2, 3].map((s) => reading(s).measuredAt));
  });

  it('ignores a repeated reading', () => {
    const buffer = appendLive([reading(1)], reading(1, 99), 10);
    expect(buffer).toEqual([reading(1)]);
  });
});
