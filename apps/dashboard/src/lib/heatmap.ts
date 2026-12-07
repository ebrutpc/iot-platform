/** 0 (nothing) to 1 (the busiest cell). */
export function intensity(value: number, max: number): number {
  return max > 0 ? value / max : 0;
}
