import type { ReadingReader, ReadingWriter } from '../../application/ports.js';
import type { Reading } from '../../domain/reading.js';
import { ReadingQuery, type ReadingBucket } from '../../domain/reading-query.js';

const DEVICE_1 = '00000000-0000-4000-8000-0000000000d1';
const DEVICE_2 = '00000000-0000-4000-8000-0000000000d2';
const TENANT = '00000000-0000-4000-8000-00000000000a';
const base = new Date('2026-12-05T00:00:00.000Z').getTime();
const at = (minutes: number) => new Date(base + minutes * 60_000);

let sequence = 0;
const reading = (overrides: Partial<Reading> = {}): Reading => ({
  deviceId: DEVICE_1,
  tenantId: TENANT,
  measuredAt: at(0),
  temperature: 4.2,
  humidity: 61.5,
  receivedAt: at(0),
  eventId: `00000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`,
  ...overrides,
});

const query = (bucket: ReadingBucket, from = at(0), to = at(24 * 60), deviceId = DEVICE_1) =>
  ReadingQuery.create({ deviceId, from, to, bucket });

/** Behaviour every reading repository must have (in-memory fake and TimescaleDB). */
export function describeReadingRepository(
  name: string,
  setup: () => Promise<ReadingWriter & ReadingReader>,
) {
  describe(`reading repository: ${name}`, () => {
    let repo: ReadingWriter & ReadingReader;

    beforeEach(async () => {
      repo = await setup();
    });

    it('stores a reading once per device and instant; the first one wins', async () => {
      expect(await repo.saveIfAbsent(reading({ temperature: 4.2 }))).toBe(true);
      expect(await repo.saveIfAbsent(reading({ temperature: 9.9 }))).toBe(false);

      expect(await repo.find(query('RAW'), 10)).toEqual([
        { time: at(0), temperature: 4.2, humidity: 61.5, samples: 1 },
      ]);
    });

    it('keeps millisecond precision of the measurement time', async () => {
      const measuredAt = new Date(base + 1234);
      await repo.saveIfAbsent(reading({ measuredAt }));

      const [point] = await repo.find(query('RAW'), 10);

      expect(point?.time).toEqual(measuredAt);
    });

    it('returns raw readings of [from, to) of one device, in time order, up to the limit', async () => {
      for (const minute of [30, 10, 20, 40]) {
        await repo.saveIfAbsent(reading({ measuredAt: at(minute), temperature: minute }));
      }
      await repo.saveIfAbsent(reading({ deviceId: DEVICE_2, measuredAt: at(15) }));

      const window = await repo.find(query('RAW', at(10), at(40)), 10);
      const limited = await repo.find(query('RAW', at(10), at(40)), 2);

      expect(window.map((p) => p.temperature)).toEqual([10, 20, 30]);
      expect(limited.map((p) => p.temperature)).toEqual([10, 20]);
    });

    it('averages per bucket; each point starts at its bucket and counts its readings', async () => {
      await repo.saveIfAbsent(reading({ measuredAt: at(5), temperature: 4, humidity: 60 }));
      await repo.saveIfAbsent(reading({ measuredAt: at(50), temperature: 6, humidity: 70 }));
      await repo.saveIfAbsent(reading({ measuredAt: at(70), temperature: 8, humidity: 80 }));

      const points = await repo.find(query('HOUR'), 10);

      expect(points).toEqual([
        { time: at(0), temperature: 5, humidity: 65, samples: 2 },
        { time: at(60), temperature: 8, humidity: 80, samples: 1 },
      ]);
    });

    it('aligns day buckets to midnight UTC and limits the number of buckets', async () => {
      const day = 24 * 60;
      for (const minute of [day + 1, 2 * day + 1, 3 * day + 1]) {
        await repo.saveIfAbsent(reading({ measuredAt: at(minute) }));
      }

      const points = await repo.find(query('DAY', at(0), at(5 * day)), 2);

      expect(points.map((p) => p.time)).toEqual([at(day), at(2 * day)]);
    });

    it('returns nothing for a device without readings', async () => {
      await repo.saveIfAbsent(reading());

      expect(await repo.find(query('RAW', at(0), at(60), DEVICE_2), 10)).toEqual([]);
    });
  });
}
