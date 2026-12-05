import { ValidationError } from '../../../shared/errors/domain-error.js';
import { BUCKET_MS, QUERY_LIMITS, ReadingQuery } from './reading-query.js';

const from = new Date('2026-12-01T00:00:00Z');
const hours = (n: number) => new Date(from.getTime() + n * 3_600_000);

describe('ReadingQuery', () => {
  it('describes a time window [from, to) of one device, raw or bucketed', () => {
    const query = ReadingQuery.create({ deviceId: 'd-1', from, to: hours(24), bucket: 'HOUR' });

    expect(query).toMatchObject({ deviceId: 'd-1', from, to: hours(24), bucket: 'HOUR' });
    expect(query.bucketMs).toBe(3_600_000);
  });

  it('has no bucket size for raw readings', () => {
    expect(
      ReadingQuery.create({ deviceId: 'd-1', from, to: hours(1), bucket: 'RAW' }).bucketMs,
    ).toBeNull();
  });

  it.each([
    ['an empty window', hours(0)],
    ['a window that ends before it starts', hours(-1)],
  ])('rejects %s', (_case, to) => {
    expect(() => ReadingQuery.create({ deviceId: 'd-1', from, to, bucket: 'RAW' })).toThrow(
      ValidationError,
    );
  });

  it('rejects windows longer than the maximum range', () => {
    const to = new Date(from.getTime() + QUERY_LIMITS.maxRangeMs + 1);

    expect(() => ReadingQuery.create({ deviceId: 'd-1', from, to, bucket: 'DAY' })).toThrow(
      /at most 31 days/,
    );
  });

  it('rejects a bucket so small that the answer would be too large', () => {
    const tooMany = new Date(from.getTime() + (QUERY_LIMITS.maxPoints + 1) * BUCKET_MS.MINUTE);

    expect(() =>
      ReadingQuery.create({ deviceId: 'd-1', from, to: tooMany, bucket: 'MINUTE' }),
    ).toThrow(/larger bucket/);
  });

  it('accepts exactly the maximum number of buckets', () => {
    const edge = new Date(from.getTime() + QUERY_LIMITS.maxPoints * BUCKET_MS.MINUTE);

    expect(() =>
      ReadingQuery.create({ deviceId: 'd-1', from, to: edge, bucket: 'MINUTE' }),
    ).not.toThrow();
  });
});
