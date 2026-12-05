import type { Principal } from '../../../../shared/auth/principal.js';
import { NotFoundError, ValidationError } from '../../../../shared/errors/domain-error.js';
import { QUERY_LIMITS } from '../../domain/reading-query.js';
import { FakeDeviceAccess, InMemoryReadingRepository } from '../testing/in-memory-adapters.js';
import { GetDeviceReadings } from './get-device-readings.js';

const viewer: Principal = { userId: 'u-1', tenantId: 'tenant-1', role: 'USER' };
const stranger: Principal = { userId: 'u-2', tenantId: 'tenant-1', role: 'USER' };
const base = new Date('2026-12-05T00:00:00Z').getTime();
const at = (minutes: number) => new Date(base + minutes * 60_000);

async function setup(readingsAtMinutes: number[] = []) {
  const readings = new InMemoryReadingRepository();
  for (const [i, minute] of readingsAtMinutes.entries()) {
    await readings.saveIfAbsent({
      deviceId: 'device-1',
      tenantId: 'tenant-1',
      measuredAt: at(minute),
      temperature: 10 + i,
      humidity: 50,
      receivedAt: at(minute),
      eventId: `e-${i}`,
    });
  }
  const access = new FakeDeviceAccess().allow(viewer.userId, 'device-1');
  return new GetDeviceReadings(readings, access);
}

describe('GetDeviceReadings', () => {
  it('returns raw readings of the window in time order', async () => {
    const getReadings = await setup([5, 1, 3]);

    const points = await getReadings.execute(viewer, {
      deviceId: 'device-1',
      from: at(0),
      to: at(60),
      bucket: 'RAW',
    });

    expect(points.map((p) => p.time)).toEqual([at(1), at(3), at(5)]);
  });

  it('averages readings per bucket', async () => {
    const getReadings = await setup([1, 2, 61]);

    const points = await getReadings.execute(viewer, {
      deviceId: 'device-1',
      from: at(0),
      to: at(120),
      bucket: 'HOUR',
    });

    expect(points).toEqual([
      { time: at(0), temperature: 10.5, humidity: 50, samples: 2 },
      { time: at(60), temperature: 12, humidity: 50, samples: 1 },
    ]);
  });

  it('reports devices the caller may not see as missing', async () => {
    const getReadings = await setup([1]);

    await expect(
      getReadings.execute(stranger, {
        deviceId: 'device-1',
        from: at(0),
        to: at(60),
        bucket: 'RAW',
      }),
    ).rejects.toThrow(NotFoundError);
  });

  it('asks for a bucket when the window holds too many raw readings', async () => {
    const getReadings = await setup(
      Array.from({ length: QUERY_LIMITS.maxPoints + 1 }, (_, i) => i),
    );

    await expect(
      getReadings.execute(viewer, {
        deviceId: 'device-1',
        from: at(0),
        to: at(QUERY_LIMITS.maxPoints + 1),
        bucket: 'RAW',
      }),
    ).rejects.toThrow(ValidationError);
  });

  it('validates the window before touching the data', async () => {
    const getReadings = await setup();

    await expect(
      getReadings.execute(viewer, { deviceId: 'device-1', from: at(10), to: at(0), bucket: 'RAW' }),
    ).rejects.toThrow(ValidationError);
  });
});
