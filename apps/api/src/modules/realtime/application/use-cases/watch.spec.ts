import { randomUUID } from 'node:crypto';
import type { DeviceConnectivityChangedV1 } from '../../../../contracts/device.v1.js';
import type { TelemetryReceivedV1 } from '../../../../contracts/telemetry.v1.js';
import type { Principal } from '../../../../shared/auth/principal.js';
import { NotFoundError } from '../../../../shared/errors/domain-error.js';
import { FakeLiveFeed, FixedDeviceAccess } from '../testing/in-memory-adapters.js';
import { WatchConnectivity } from './watch-connectivity.js';
import { WatchDeviceTelemetry } from './watch-device-telemetry.js';

const ALICE: Principal = { userId: 'alice', tenantId: 'tenant-a', role: 'USER' };

const reading = (deviceId: string, temperature: number): TelemetryReceivedV1 => ({
  eventId: randomUUID(),
  tenantId: 'tenant-a',
  deviceId,
  sensorId: `sensor-${deviceId}`,
  measuredAt: '2026-12-05T10:00:00.000Z',
  receivedAt: '2026-12-05T10:00:01.000Z',
  temperature,
  humidity: 50,
});

const change = (deviceId: string): DeviceConnectivityChangedV1 => ({
  eventId: randomUUID(),
  tenantId: 'tenant-a',
  deviceId,
  status: 'OFFLINE',
  previousStatus: 'ONLINE',
  reason: 'TIMEOUT',
  changedAt: '2026-12-05T10:00:00.000Z',
  lastSeenAt: '2026-12-05T09:58:00.000Z',
});

/**
 * Starts pulling (PubSub iterators subscribe on the first next(), as GraphQL
 * does right away) and returns the pending first value.
 */
async function firstOf<T>(stream: AsyncIterator<T>) {
  const first = stream.next();
  await new Promise((resolve) => setImmediate(resolve));
  return { first }; // wrapped: an async function would otherwise wait for it
}

function setup(visible = ['mine', 'also-mine']) {
  const feed = new FakeLiveFeed();
  const access = new FixedDeviceAccess(visible);
  return {
    feed,
    access,
    telemetry: new WatchDeviceTelemetry(access, feed),
    connectivity: new WatchConnectivity(access, feed),
  };
}

describe('WatchDeviceTelemetry', () => {
  it("streams the device's readings and nothing else", async () => {
    const { feed, telemetry } = setup();
    const stream = await telemetry.execute(ALICE, 'mine');
    const { first } = await firstOf(stream);

    await feed.emitTelemetry(reading('other', 1));
    await feed.emitTelemetry(reading('mine', 2));

    expect((await first).value).toMatchObject({ deviceId: 'mine', temperature: 2 });
    await stream.return?.();
  });

  it('refuses a device the caller cannot see, as if it did not exist', async () => {
    const { telemetry } = setup();

    await expect(telemetry.execute(ALICE, 'not-mine')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('checks access once, when subscribing (not per reading)', async () => {
    const { feed, access, telemetry } = setup();
    const stream = await telemetry.execute(ALICE, 'mine');
    const { first } = await firstOf(stream);

    await feed.emitTelemetry(reading('mine', 1));
    await feed.emitTelemetry(reading('mine', 2));
    await first;
    await stream.next();

    expect(access.checks).toEqual(['mine']);
    await stream.return?.();
  });
});

describe('WatchConnectivity', () => {
  it('streams changes of every device the caller can see', async () => {
    const { feed, connectivity } = setup();
    const stream = await connectivity.execute(ALICE, null);
    const { first } = await firstOf(stream);

    await feed.emitConnectivity(change('not-mine'));
    await feed.emitConnectivity(change('mine'));
    await feed.emitConnectivity(change('also-mine'));

    expect((await first).value).toMatchObject({ deviceId: 'mine' });
    expect((await stream.next()).value).toMatchObject({ deviceId: 'also-mine' });
    await stream.return?.();
  });

  it('can be narrowed to one device, which the caller must be able to see', async () => {
    const { feed, connectivity } = setup();
    const stream = await connectivity.execute(ALICE, 'also-mine');
    const { first } = await firstOf(stream);

    await feed.emitConnectivity(change('mine'));
    await feed.emitConnectivity(change('also-mine'));

    expect((await first).value).toMatchObject({ deviceId: 'also-mine' });
    await stream.return?.();
    await expect(connectivity.execute(ALICE, 'not-mine')).rejects.toBeInstanceOf(NotFoundError);
  });
});
