import { DeviceConnectivity } from './device-connectivity.js';

const t = (seconds: number) => new Date(Date.UTC(2026, 11, 5, 10, 0, seconds));
const OFFLINE_AFTER_MS = 90_000;
const fresh = () => DeviceConnectivity.unknown('device-1', 'tenant-1');

describe('DeviceConnectivity', () => {
  it('starts UNKNOWN: the device was never heard from', () => {
    expect(fresh()).toMatchObject({ status: 'UNKNOWN', lastSeenAt: null, changedAt: null });
  });

  it('goes ONLINE on the first heartbeat and reports the change', () => {
    const c = fresh();

    c.heartbeat(t(0));

    expect(c).toMatchObject({ status: 'ONLINE', lastSeenAt: t(0), changedAt: t(0) });
    expect(c.pullChanges()).toEqual([
      {
        deviceId: 'device-1',
        tenantId: 'tenant-1',
        status: 'ONLINE',
        previousStatus: 'UNKNOWN',
        reason: 'HEARTBEAT',
        changedAt: t(0),
        lastSeenAt: t(0),
      },
    ]);
  });

  it('only refreshes lastSeenAt on further heartbeats: no change, no event', () => {
    const c = fresh();
    c.heartbeat(t(0));
    c.pullChanges();

    c.heartbeat(t(30));

    expect(c).toMatchObject({ status: 'ONLINE', lastSeenAt: t(30), changedAt: t(0) });
    expect(c.pullChanges()).toEqual([]);
  });

  it('goes OFFLINE when the broker delivers the last will', () => {
    const c = fresh();
    c.heartbeat(t(0));
    c.pullChanges();

    c.disconnected(t(10));

    expect(c).toMatchObject({ status: 'OFFLINE', lastSeenAt: t(0), changedAt: t(10) });
    expect(c.pullChanges()).toMatchObject([
      { status: 'OFFLINE', previousStatus: 'ONLINE', reason: 'DISCONNECTED', changedAt: t(10) },
    ]);
  });

  it('comes back ONLINE with the next heartbeat after going offline', () => {
    const c = fresh();
    c.heartbeat(t(0));
    c.disconnected(t(10));
    c.pullChanges();

    c.heartbeat(t(20));

    expect(c.pullChanges()).toMatchObject([
      { status: 'ONLINE', previousStatus: 'OFFLINE', reason: 'HEARTBEAT' },
    ]);
  });

  it('ignores a last will older than the latest heartbeat (the device already reconnected)', () => {
    const c = fresh();
    c.heartbeat(t(30));
    c.pullChanges();

    c.disconnected(t(10));

    expect(c.status).toBe('ONLINE');
    expect(c.pullChanges()).toEqual([]);
  });

  it('ignores a heartbeat older than what it has already seen', () => {
    const c = fresh();
    c.heartbeat(t(30));
    c.disconnected(t(40));
    c.pullChanges();

    c.heartbeat(t(20));

    expect(c).toMatchObject({ status: 'OFFLINE', lastSeenAt: t(30) });
    expect(c.pullChanges()).toEqual([]);
  });

  it('treats a last will of a never-seen device as OFFLINE', () => {
    const c = fresh();

    c.disconnected(t(5));

    expect(c).toMatchObject({ status: 'OFFLINE', lastSeenAt: t(5) });
    expect(c.pullChanges()).toMatchObject([{ previousStatus: 'UNKNOWN', reason: 'DISCONNECTED' }]);
  });

  it('times out an ONLINE device that stayed silent for too long', () => {
    const c = fresh();
    c.heartbeat(t(0));
    c.pullChanges();

    c.timeOut(t(89), OFFLINE_AFTER_MS);
    expect(c.status).toBe('ONLINE');

    c.timeOut(t(90), OFFLINE_AFTER_MS);
    expect(c).toMatchObject({ status: 'OFFLINE', lastSeenAt: t(0), changedAt: t(90) });
    expect(c.pullChanges()).toMatchObject([{ reason: 'TIMEOUT', previousStatus: 'ONLINE' }]);
  });

  it('does not time out a device that is not ONLINE (idempotent sweep)', () => {
    const c = fresh();
    c.heartbeat(t(0));
    c.timeOut(t(100), OFFLINE_AFTER_MS);
    c.pullChanges();

    c.timeOut(t(200), OFFLINE_AFTER_MS);

    expect(c.pullChanges()).toEqual([]);
  });

  it('hands out its changes once', () => {
    const c = fresh();
    c.heartbeat(t(0));

    expect(c.pullChanges()).toHaveLength(1);
    expect(c.pullChanges()).toEqual([]);
  });
});
