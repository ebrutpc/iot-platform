import {
  FixedClock,
  InMemoryDeviceDirectory,
  RecordingPublisher,
} from '../testing/in-memory-adapters.js';
import { IngestTelemetry } from './ingest-telemetry.js';

const TENANT = 'tenant-acme';
const DEVICE = { deviceId: 'device-1', tenantId: TENANT, active: true };
const TOPIC = `t/${TENANT}/d/temp_sensor_01/telemetry`;
const now = new Date('2026-12-05T10:00:00Z');
const UUID = /^[0-9a-f-]{36}$/;

const encode = (value: unknown) =>
  new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value));
const reading = (overrides: object = {}) =>
  encode({
    sensor_id: 'temp_sensor_01',
    timestamp: now.getTime() / 1000 - 60,
    temperature: 25.4,
    humidity: 55.2,
    ...overrides,
  });

function setup() {
  const directory = new InMemoryDeviceDirectory().add('temp_sensor_01', DEVICE);
  const publisher = new RecordingPublisher();
  const ingest = new IngestTelemetry(directory, publisher, new FixedClock(now));
  return { directory, publisher, ingest };
}

describe('IngestTelemetry', () => {
  it('publishes a valid reading from a known device, enriched with tenant and device', async () => {
    const { ingest, publisher } = setup();

    const outcome = await ingest.execute({ topic: TOPIC, payload: reading() });

    expect(outcome).toEqual({ status: 'accepted', eventId: expect.stringMatching(UUID) });
    expect(publisher.received).toEqual([
      {
        eventId: outcome.eventId,
        tenantId: TENANT,
        deviceId: 'device-1',
        sensorId: 'temp_sensor_01',
        measuredAt: '2026-12-05T09:59:00.000Z',
        receivedAt: '2026-12-05T10:00:00.000Z',
        temperature: 25.4,
        humidity: 55.2,
      },
    ]);
    expect(publisher.rejected).toEqual([]);
  });

  it('gives every message its own event id', async () => {
    const { ingest } = setup();

    const first = await ingest.execute({ topic: TOPIC, payload: reading() });
    const second = await ingest.execute({ topic: TOPIC, payload: reading() });

    expect(first.eventId).not.toBe(second.eventId);
  });

  it('quarantines a malformed payload from a known device, keeping who sent it', async () => {
    const { ingest, publisher } = setup();

    const outcome = await ingest.execute({ topic: TOPIC, payload: encode('{"sensor_id": ') });

    expect(outcome).toEqual({
      status: 'rejected',
      eventId: expect.stringMatching(UUID),
      reason: 'MALFORMED_JSON',
      detail: expect.any(String),
    });
    expect(publisher.received).toEqual([]);
    expect(publisher.rejected).toEqual([
      {
        eventId: outcome.eventId,
        receivedAt: '2026-12-05T10:00:00.000Z',
        topic: TOPIC,
        tenantId: TENANT,
        deviceId: 'device-1',
        reason: 'MALFORMED_JSON',
        detail: 'payload is not valid JSON',
        payload: '{"sensor_id": ',
      },
    ]);
  });

  it('quarantines readings from unknown devices without guessing a tenant', async () => {
    const { ingest, publisher } = setup();
    const topic = `t/${TENANT}/d/ghost_sensor/telemetry`;

    const outcome = await ingest.execute({
      topic,
      payload: reading({ sensor_id: 'ghost_sensor' }),
    });

    expect(outcome).toMatchObject({ status: 'rejected', reason: 'UNKNOWN_DEVICE' });
    expect(publisher.rejected[0]).toMatchObject({ tenantId: null, deviceId: null, topic });
  });

  it('refuses a device publishing under another tenant', async () => {
    const { ingest, publisher } = setup();

    const outcome = await ingest.execute({
      topic: 't/tenant-globex/d/temp_sensor_01/telemetry',
      payload: reading(),
    });

    expect(outcome).toMatchObject({ status: 'rejected', reason: 'TENANT_MISMATCH' });
    // Attributed to the tenant that owns the device, not the one the topic claims.
    expect(publisher.rejected[0]).toMatchObject({ tenantId: TENANT, deviceId: 'device-1' });
  });

  it('refuses readings from a deactivated device', async () => {
    const { ingest, directory } = setup();
    directory.add('temp_sensor_01', { ...DEVICE, active: false });

    const outcome = await ingest.execute({ topic: TOPIC, payload: reading() });

    expect(outcome).toMatchObject({ status: 'rejected', reason: 'DEVICE_INACTIVE' });
  });

  it('refuses a payload whose sensor_id differs from the topic', async () => {
    const { ingest } = setup();

    const outcome = await ingest.execute({
      topic: TOPIC,
      payload: reading({ sensor_id: 'temp_sensor_02' }),
    });

    expect(outcome).toMatchObject({ status: 'rejected', reason: 'SENSOR_MISMATCH' });
  });

  it('refuses unexpected topics without looking up a device', async () => {
    const { ingest, directory } = setup();

    const outcome = await ingest.execute({ topic: 'something/else', payload: reading() });

    expect(outcome).toMatchObject({ status: 'rejected', reason: 'INVALID_TOPIC' });
    expect(directory.lookups).toBe(0);
  });

  it('keeps at most 1 KiB of an oversized payload in the quarantine event', async () => {
    const { ingest, publisher } = setup();

    await ingest.execute({ topic: TOPIC, payload: encode('x'.repeat(100_000)) });

    const [quarantined] = publisher.rejected;
    expect(quarantined?.reason).toBe('PAYLOAD_TOO_LARGE');
    expect(quarantined?.payload).toHaveLength(1024);
  });

  it('fails (so the message is not acknowledged) when the event cannot be published', async () => {
    const { ingest, publisher } = setup();
    publisher.failWith(new Error('pulsar unavailable'));

    await expect(ingest.execute({ topic: TOPIC, payload: reading() })).rejects.toThrow(
      'pulsar unavailable',
    );
    await expect(ingest.execute({ topic: TOPIC, payload: encode('nope') })).rejects.toThrow(
      'pulsar unavailable',
    );
  });
});
