export interface Point {
  /** Time (ms) or any increasing x value. */
  readonly t: number;
  readonly v: number;
}

/** Value range with a little headroom, so lines do not touch the edges. */
export function domain(values: readonly number[]): [number, number] {
  if (values.length === 0) return [0, 1];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = max === min ? 1 : (max - min) * 0.1;
  return [min - pad, max + pad];
}

/** Linear mapping from a value range to a pixel range. */
export function scale([d0, d1]: readonly [number, number], [r0, r1]: readonly [number, number]) {
  const span = d1 - d0 || 1;
  return (value: number) => r0 + ((value - d0) / span) * (r1 - r0);
}

export function linePath(
  points: readonly Point[],
  size: { width: number; height: number; valueDomain?: readonly [number, number] },
): string {
  if (points.length === 0) return '';
  const times = points.map((p) => p.t);
  const x = scale([Math.min(...times), Math.max(...times)], [0, size.width]);
  const y = scale(size.valueDomain ?? domain(points.map((p) => p.v)), [size.height, 0]);
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'}${round(x(p.t))},${round(y(p.v))}`).join('');
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}
