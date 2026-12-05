import {
  FixedClock,
  InMemoryDeviceDirectory,
  RecordingPublisher,
} from '../testing/in-memory-adapters.js';
import { IngestPresence } from './ingest-presence.js';

const TENANT = 'tenant-acme';
const DEVICE = { deviceId: 'device-1', tenantId: TENANT, active: true };
const now = new Date('2026-12-05T10:00:00Z');
const topic = (channel: string, tenant = TENANT, sensor = 'temp_sensor_01') =>
  `t/${tenant}/d/${sensor}/${channel}`;
const text = (value: string) => new TextEncoder().encode(value);

function setup() {
  const directory = new InMemoryDeviceDirectory().add('temp_sensor_01', DEVICE);
  const publisher = new RecordingPublisher();
  return {
    directory,
    publisher,
    ingest: new IngestPresence(directory, publisher, new FixedClock(now)),
  };
}

describe('IngestPresence', () => {
  it('publishes a heartbeat of a known device, observed at the time it arrived', async () => {
    const { ingest, publisher } = setup();

    const outcome = await ingest.execute({ topic: topic('heartbeat'), payload: text('') });

    expect(outcome).toEqual({ status: 'accepted', eventId: expect.any(String) });
    expect(publisher.presence).toEqual([
      {
        eventId: outcome.eventId,
        tenantId: TENANT,
        deviceId: 'device-1',
        sensorId: 'temp_sensor_01',
        kind: 'HEARTBEAT',
        observedAt: '2026-12-05T10:00:00.000Z',
      },
    ]);
  });

  it('publishes a disconnect when the broker delivers the device’s last will', async () => {
    const { ingest, publisher } = setup();

    await ingest.execute({ topic: topic('status'), payload: text('offline') });

    expect(publisher.presence[0]?.kind).toBe('DISCONNECTED');
  });

  it.each([
    ['an unknown device', topic('heartbeat', TENANT, 'ghost'), 'heartbeat', 'UNKNOWN_DEVICE'],
    ['another tenant’s topic', topic('heartbeat', 'tenant-globex'), '', 'TENANT_MISMATCH'],
    ['an unreadable status', topic('status'), 'napping', 'SCHEMA_VIOLATION'],
    ['a telemetry topic', topic('telemetry'), '{}', 'INVALID_TOPIC'],
  ])('ignores %s without publishing anything', async (_case, messageTopic, payload, reason) => {
    const { ingest, publisher } = setup();

    const outcome = await ingest.execute({ topic: messageTopic, payload: text(payload) });

    expect(outcome).toMatchObject({ status: 'rejected', reason });
    expect(publisher.presence).toEqual([]);
    expect(publisher.rejected).toEqual([]);
  });

  it('ignores signals of a deactivated device', async () => {
    const { ingest, directory, publisher } = setup();
    directory.add('temp_sensor_01', { ...DEVICE, active: false });

    const outcome = await ingest.execute({ topic: topic('heartbeat'), payload: text('') });

    expect(outcome).toMatchObject({ status: 'rejected', reason: 'DEVICE_INACTIVE' });
    expect(publisher.presence).toEqual([]);
  });

  it('fails (so the message is not acknowledged) when the event cannot be published', async () => {
    const { ingest, publisher } = setup();
    publisher.failWith(new Error('pulsar unavailable'));

    await expect(ingest.execute({ topic: topic('heartbeat'), payload: text('') })).rejects.toThrow(
      'pulsar unavailable',
    );
  });
});
