import { ArgsType, Field, Float, Int, ObjectType, registerEnumType } from '@nestjs/graphql';
import type { ReadingPoint } from '../../domain/reading.js';
import type { ReadingBucket } from '../../domain/reading-query.js';

export const ReadingBucketEnum = {
  RAW: 'RAW',
  MINUTE: 'MINUTE',
  HOUR: 'HOUR',
  DAY: 'DAY',
} as const satisfies Record<ReadingBucket, ReadingBucket>;
registerEnumType(ReadingBucketEnum, {
  name: 'ReadingBucket',
  description: 'RAW: every reading. Otherwise averages per minute, hour or day (UTC).',
});

@ObjectType('ReadingPoint', { description: 'A raw reading, or the average of one bucket.' })
export class ReadingPointType {
  @Field({ description: 'Measurement time, or the start of the bucket.' }) time: Date;
  @Field(() => Float, { description: '°C' }) temperature: number;
  @Field(() => Float, { description: 'Relative humidity, %' }) humidity: number;
  @Field(() => Int, { description: 'Readings behind this point (1 for RAW).' }) samples: number;

  static from(point: ReadingPoint): ReadingPointType {
    return { ...point };
  }
}

@ArgsType()
export class ReadingsArgs {
  @Field({ description: 'Start of the window (inclusive).' }) from: Date;
  @Field({ description: 'End of the window (exclusive); at most 31 days after `from`.' }) to: Date;
  @Field(() => ReadingBucketEnum, { defaultValue: 'RAW' }) bucket: ReadingBucket;
}
