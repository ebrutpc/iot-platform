import { randomUUID } from 'node:crypto';
import type { TelemetryReceivedV1 } from '../../../../contracts/telemetry.v1.js';
import { ReadingQuery } from '../../domain/reading-query.js';
import { InMemoryReadingRepository } from '../testing/in-memory-adapters.js';
import { RecordReading } from './record-reading.js';

const event = (overrides: Partial<TelemetryReceivedV1> = {}): TelemetryReceivedV1 => ({
  eventId: randomUUID(),
  tenantId: 'tenant-1',
  deviceId: 'device-1',
  sensorId: 'temp_sensor_01',
  measuredAt: '2026-12-05T09:59:00.000Z',
  receivedAt: '2026-12-05T10:00:00.000Z',
  temperature: 4.2,
  humidity: 61.5,
  ...overrides,
});

const window = ReadingQuery.create({
  deviceId: 'device-1',
  from: new Date('2026-12-05T00:00:00Z'),
  to: new Date('2026-12-06T00:00:00Z'),
  bucket: 'RAW',
});

describe('RecordReading', () => {
  it('stores the reading of a telemetry event', async () => {
    const readings = new InMemoryReadingRepository();

    const result = await new RecordReading(readings).execute(event());

    expect(result).toEqual({ stored: true });
    expect(await readings.find(window, 10)).toEqual([
      { time: new Date('2026-12-05T09:59:00Z'), temperature: 4.2, humidity: 61.5, samples: 1 },
    ]);
  });

  it('is idempotent: a redelivered event (same device, same instant) is stored once', async () => {
    const readings = new InMemoryReadingRepository();
    const record = new RecordReading(readings);
    const first = event();

    await record.execute(first);
    // At-least-once delivery: the same reading may arrive again, even under a new event id.
    const again = await record.execute({ ...first, eventId: randomUUID() });

    expect(again).toEqual({ stored: false });
    expect(await readings.find(window, 10)).toHaveLength(1);
  });

  it('keeps readings of different instants and devices apart', async () => {
    const readings = new InMemoryReadingRepository();
    const record = new RecordReading(readings);

    await record.execute(event());
    await record.execute(event({ measuredAt: '2026-12-05T10:00:00.000Z' }));
    await record.execute(event({ deviceId: 'device-2' }));

    expect(await readings.find(window, 10)).toHaveLength(2);
  });
});
