import { domain, linePath, scale } from './chart';

describe('chart helpers', () => {
  it('pads the value domain so a line never touches the edges', () => {
    expect(domain([10, 20])).toEqual([9, 21]);
  });

  it('gives a flat series some room', () => {
    expect(domain([5, 5])).toEqual([4, 6]);
  });

  it('defaults to [0, 1] without values', () => {
    expect(domain([])).toEqual([0, 1]);
  });

  it('maps a value range onto pixels', () => {
    const y = scale([0, 10], [100, 0]);
    expect(y(0)).toBe(100);
    expect(y(5)).toBe(50);
    expect(y(10)).toBe(0);
  });

  it('draws points left to right, higher values higher up', () => {
    const path = linePath(
      [
        { t: 0, v: 0 },
        { t: 10, v: 10 },
      ],
      { width: 100, height: 50, valueDomain: [0, 10] },
    );
    expect(path).toBe('M0,50L100,0');
  });

  it('draws nothing for no points', () => {
    expect(linePath([], { width: 100, height: 50 })).toBe('');
  });
});
