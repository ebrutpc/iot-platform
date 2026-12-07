import { intensity } from './heatmap';

describe('heatmap intensity', () => {
  it('is relative to the busiest cell', () => {
    expect(intensity(5, 10)).toBe(0.5);
    expect(intensity(10, 10)).toBe(1);
  });

  it('is zero when nothing happened at all', () => {
    expect(intensity(0, 0)).toBe(0);
  });
});
