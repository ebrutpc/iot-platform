import { ValidationError } from '../../../shared/errors/domain-error.js';

export type ReadingBucket = 'RAW' | 'MINUTE' | 'HOUR' | 'DAY';

export const BUCKET_MS = {
  MINUTE: 60_000,
  HOUR: 3_600_000,
  DAY: 86_400_000,
} as const satisfies Record<Exclude<ReadingBucket, 'RAW'>, number>;

export const QUERY_LIMITS = {
  maxRangeMs: 31 * BUCKET_MS.DAY,
  /** Upper bound of points in one answer (raw readings or buckets). */
  maxPoints: 10_000,
} as const;

/**
 * A request for one device's readings in [from, to), raw or averaged per
 * bucket. Bounded so that one query can neither scan nor return too much.
 */
export class ReadingQuery {
  private constructor(
    readonly deviceId: string,
    readonly from: Date,
    readonly to: Date,
    readonly bucket: ReadingBucket,
  ) {}

  static create(input: {
    deviceId: string;
    from: Date;
    to: Date;
    bucket: ReadingBucket;
  }): ReadingQuery {
    const rangeMs = input.to.getTime() - input.from.getTime();
    if (!(rangeMs > 0)) throw new ValidationError('`to` must be after `from`');
    if (rangeMs > QUERY_LIMITS.maxRangeMs) {
      throw new ValidationError('The time range can be at most 31 days');
    }
    const query = new ReadingQuery(input.deviceId, input.from, input.to, input.bucket);
    if (query.bucketMs && Math.ceil(rangeMs / query.bucketMs) > QUERY_LIMITS.maxPoints) {
      throw new ValidationError(
        `Too many buckets (more than ${QUERY_LIMITS.maxPoints}): choose a larger bucket`,
      );
    }
    return query;
  }

  /** Bucket width in milliseconds; null for raw readings. */
  get bucketMs(): number | null {
    return this.bucket === 'RAW' ? null : BUCKET_MS[this.bucket];
  }
}
