import { randomUUID } from 'node:crypto';
import type Pulsar from 'pulsar-client';
import { InMemoryConnectivityRepository } from '../../application/testing/in-memory-connectivity.js';
import { RecordPresence } from '../../application/use-cases/record-presence.js';
import { presenceEventHandler } from './presence-event-handler.js';

const DEVICE = '00000000-0000-4000-8000-0000000000d1';
const event = {
  eventId: randomUUID(),
  tenantId: '00000000-0000-4000-8000-00000000000a',
  deviceId: DEVICE,
  sensorId: 'temp_sensor_01',
  kind: 'HEARTBEAT',
  observedAt: '2026-12-05T10:00:00.000Z',
};

const message = (data: string) => ({ getData: () => Buffer.from(data) }) as Pulsar.Message;

describe('presenceEventHandler', () => {
  it('applies a device.presence.v1 message to the device connectivity', async () => {
    const repo = new InMemoryConnectivityRepository();
    const handle = presenceEventHandler(new RecordPresence(repo));

    await handle(message(JSON.stringify(event)));

    expect(await repo.find(DEVICE)).toMatchObject({ status: 'ONLINE' });
  });

  it('rejects a message that breaks the contract (it ends up in the dead letter topic)', async () => {
    const handle = presenceEventHandler(new RecordPresence(new InMemoryConnectivityRepository()));

    await expect(handle(message(JSON.stringify({ ...event, kind: 'MAYBE' })))).rejects.toThrow(
      /device.presence.v1/,
    );
  });
});
