import { randomUUID } from 'node:crypto';
import type { DevicePresenceV1 } from '../../../../contracts/device.v1.js';
import { ConcurrencyConflictError } from '../../../../shared/errors/concurrency-conflict-error.js';
import { InMemoryConnectivityRepository } from '../testing/in-memory-connectivity.js';
import { DetectOfflineDevices } from './detect-offline-devices.js';
import { GetConnectivity } from './get-connectivity.js';
import { RecordPresence } from './record-presence.js';

const t = (seconds: number) => new Date(Date.UTC(2026, 11, 5, 10, 0, seconds));
const settings = { offlineAfterMs: 90_000 };

const presence = (
  kind: DevicePresenceV1['kind'],
  seconds: number,
  deviceId = 'device-1',
): DevicePresenceV1 => ({
  eventId: randomUUID(),
  tenantId: 'tenant-1',
  deviceId,
  sensorId: `sensor-${deviceId}`,
  kind,
  observedAt: t(seconds).toISOString(),
});

function setup() {
  const repo = new InMemoryConnectivityRepository();
  const clock = { current: t(0), now: () => clock.current };
  return {
    repo,
    clock,
    record: new RecordPresence(repo),
    detect: new DetectOfflineDevices(repo, clock, settings),
    get: new GetConnectivity(repo),
  };
}

describe('RecordPresence', () => {
  it('brings a device online with its first heartbeat; one change in the outbox', async () => {
    const { record, get, repo } = setup();

    await record.execute(presence('HEARTBEAT', 0));

    expect(await get.execute('device-1')).toEqual({
      status: 'ONLINE',
      lastSeenAt: t(0),
      changedAt: t(0),
    });
    expect(repo.outbox).toMatchObject([{ status: 'ONLINE', reason: 'HEARTBEAT' }]);
  });

  it('writes no event for heartbeats that change nothing', async () => {
    const { record, repo } = setup();

    await record.execute(presence('HEARTBEAT', 0));
    await record.execute(presence('HEARTBEAT', 30));
    await record.execute(presence('HEARTBEAT', 60));

    expect(repo.outbox).toHaveLength(1);
  });

  it('takes a device offline on its last will', async () => {
    const { record, get, repo } = setup();

    await record.execute(presence('HEARTBEAT', 0));
    await record.execute(presence('DISCONNECTED', 5));

    expect((await get.execute('device-1')).status).toBe('OFFLINE');
    expect(repo.outbox.map((c) => c.reason)).toEqual(['HEARTBEAT', 'DISCONNECTED']);
  });
});

describe('DetectOfflineDevices', () => {
  it('times out devices silent for longer than the limit, and only those', async () => {
    const { record, detect, clock, get, repo } = setup();
    await record.execute(presence('HEARTBEAT', 0, 'quiet'));
    await record.execute(presence('HEARTBEAT', 50, 'chatty'));

    clock.current = t(100);
    const result = await detect.execute();

    expect(result).toEqual({ markedOffline: 1 });
    expect((await get.execute('quiet')).status).toBe('OFFLINE');
    expect((await get.execute('chatty')).status).toBe('ONLINE');
    expect(repo.outbox.at(-1)).toMatchObject({
      deviceId: 'quiet',
      reason: 'TIMEOUT',
      changedAt: t(100),
    });
  });

  it('is idempotent: running it again changes nothing', async () => {
    const { record, detect, clock, repo } = setup();
    await record.execute(presence('HEARTBEAT', 0));
    clock.current = t(100);

    await detect.execute();
    const again = await detect.execute();

    expect(again).toEqual({ markedOffline: 0 });
    expect(repo.outbox.filter((c) => c.reason === 'TIMEOUT')).toHaveLength(1);
  });

  it('skips a device that changed concurrently (e.g. another instance or a heartbeat won)', async () => {
    const { record, detect, clock, repo } = setup();
    await record.execute(presence('HEARTBEAT', 0));
    clock.current = t(100);
    const save = repo.save.bind(repo);
    repo.save = () => Promise.reject(new ConcurrencyConflictError('Device connectivity'));

    await expect(detect.execute()).resolves.toEqual({ markedOffline: 0 });
    repo.save = save;
  });
});

describe('GetConnectivity', () => {
  it('reports UNKNOWN for a device that was never heard from', async () => {
    const { get } = setup();

    expect(await get.execute('device-1')).toEqual({
      status: 'UNKNOWN',
      lastSeenAt: null,
      changedAt: null,
    });
  });
});
