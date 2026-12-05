/** One stored measurement. A device has at most one reading per instant (measuredAt). */
export interface Reading {
  readonly deviceId: string;
  readonly tenantId: string;
  readonly measuredAt: Date;
  readonly temperature: number;
  readonly humidity: number;
  readonly receivedAt: Date;
  /** The telemetry.raw.v1 event it came from (traceability). */
  readonly eventId: string;
}

/** A point of a reading series: one raw reading, or the average of a bucket. */
export interface ReadingPoint {
  /** Start of the bucket (or the measurement time for raw readings). */
  readonly time: Date;
  readonly temperature: number;
  readonly humidity: number;
  /** How many readings the point stands for (1 for raw readings). */
  readonly samples: number;
}
