import type { Principal } from '../../../../shared/auth/principal.js';
import { NotFoundError, ValidationError } from '../../../../shared/errors/domain-error.js';
import type { ReadingPoint } from '../../domain/reading.js';
import { QUERY_LIMITS, ReadingQuery, type ReadingBucket } from '../../domain/reading-query.js';
import type { DeviceAccess, ReadingReader } from '../ports.js';

export interface GetDeviceReadingsInput {
  deviceId: string;
  from: Date;
  to: Date;
  bucket: ReadingBucket;
}

/** A device's readings in a time window, raw or averaged per bucket, for callers who may see it. */
export class GetDeviceReadings {
  constructor(
    private readonly readings: ReadingReader,
    private readonly devices: DeviceAccess,
  ) {}

  async execute(actor: Principal, input: GetDeviceReadingsInput): Promise<ReadingPoint[]> {
    const query = ReadingQuery.create(input);
    if (!(await this.devices.canView(actor, query.deviceId))) {
      throw new NotFoundError('Device not found');
    }

    // One extra row tells "exactly at the limit" apart from "more than the limit".
    const points = await this.readings.find(query, QUERY_LIMITS.maxPoints + 1);
    if (points.length > QUERY_LIMITS.maxPoints) {
      throw new ValidationError(
        `More than ${QUERY_LIMITS.maxPoints} readings in this window: use a bucket or a shorter window`,
      );
    }
    return points;
  }
}
