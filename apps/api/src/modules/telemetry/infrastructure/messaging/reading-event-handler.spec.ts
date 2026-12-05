import { randomUUID } from 'node:crypto';
import type Pulsar from 'pulsar-client';
import { InMemoryReadingRepository } from '../../application/testing/in-memory-adapters.js';
import { RecordReading } from '../../application/use-cases/record-reading.js';
import { ReadingQuery } from '../../domain/reading-query.js';
import { readingEventHandler } from './reading-event-handler.js';

const DEVICE = '00000000-0000-4000-8000-0000000000d1';
const event = {
  eventId: randomUUID(),
  tenantId: '00000000-0000-4000-8000-00000000000a',
  deviceId: DEVICE,
  sensorId: 'temp_sensor_01',
  measuredAt: '2026-12-05T09:59:00.000Z',
  receivedAt: '2026-12-05T10:00:00.000Z',
  temperature: 4.2,
  humidity: 61.5,
};

/** Just enough of a Pulsar message for the handler. */
const message = (data: string) => ({ getData: () => Buffer.from(data) }) as Pulsar.Message;

function setup() {
  const readings = new InMemoryReadingRepository();
  const handle = readingEventHandler(new RecordReading(readings));
  const stored = () =>
    readings.find(
      ReadingQuery.create({
        deviceId: DEVICE,
        from: new Date('2026-12-05T00:00:00Z'),
        to: new Date('2026-12-06T00:00:00Z'),
        bucket: 'RAW',
      }),
      10,
    );
  return { handle, stored };
}

describe('readingEventHandler', () => {
  it('stores the reading of a telemetry.raw.v1 message', async () => {
    const { handle, stored } = setup();

    await handle(message(JSON.stringify(event)));

    expect(await stored()).toHaveLength(1);
  });

  it('accepts a redelivered message without storing it twice', async () => {
    const { handle, stored } = setup();

    await handle(message(JSON.stringify(event)));
    await handle(message(JSON.stringify(event)));

    expect(await stored()).toHaveLength(1);
  });

  it('fails on a message that is not JSON (it ends up in the dead letter topic)', async () => {
    const { handle } = setup();

    await expect(handle(message('not json'))).rejects.toThrow();
  });

  it('fails on a message that breaks the contract, naming the field', async () => {
    const { handle, stored } = setup();

    await expect(
      handle(message(JSON.stringify({ ...event, temperature: 'cold' }))),
    ).rejects.toThrow(/temperature/);
    expect(await stored()).toEqual([]);
  });
});
