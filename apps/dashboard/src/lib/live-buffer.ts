export interface Reading {
  readonly measuredAt: string;
  readonly temperature: number;
  readonly humidity: number;
}

/**
 * Adds a live reading to a time-ordered window of at most `max` readings.
 * Live delivery is at least once and may reorder, so duplicates are dropped
 * and late readings slot into place.
 */
export function appendLive<T extends Reading>(buffer: readonly T[], reading: T, max: number): T[] {
  if (buffer.some((r) => r.measuredAt === reading.measuredAt)) return [...buffer];
  const next = [...buffer, reading].sort(
    (a, b) => Date.parse(a.measuredAt) - Date.parse(b.measuredAt),
  );
  return next.slice(-max);
}
