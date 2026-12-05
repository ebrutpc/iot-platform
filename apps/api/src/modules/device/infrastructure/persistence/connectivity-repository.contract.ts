import { ConcurrencyConflictError } from '../../../../shared/errors/concurrency-conflict-error.js';
import type { ConnectivityRepository } from '../../application/ports.js';
import {
  DeviceConnectivity,
  type ConnectivityReason,
  type ConnectivityStatus,
} from '../../domain/device-connectivity.js';

export interface ConnectivityTestSubject {
  repo: ConnectivityRepository;
  /** A registered device (the PostgreSQL table references the registry). */
  newDevice(): Promise<{ deviceId: string; tenantId: string }>;
  /** What the outbox holds, oldest first. */
  outbox(): Promise<{ deviceId: string; status: ConnectivityStatus; reason: ConnectivityReason }[]>;
}

const t = (seconds: number) => new Date(Date.UTC(2026, 11, 5, 10, 0, seconds));

/** Behaviour every ConnectivityRepository must have (in-memory fake and PostgreSQL). */
export function describeConnectivityRepository(
  name: string,
  setup: () => Promise<ConnectivityTestSubject>,
) {
  describe(`connectivity repository: ${name}`, () => {
    let subject: ConnectivityTestSubject;

    beforeEach(async () => {
      subject = await setup();
    });

    it('finds nothing for a device never heard from', async () => {
      const { deviceId } = await subject.newDevice();

      expect(await subject.repo.find(deviceId)).toBeNull();
    });

    it('round-trips the state and appends its changes to the outbox', async () => {
      const { deviceId, tenantId } = await subject.newDevice();
      const c = DeviceConnectivity.unknown(deviceId, tenantId);
      c.heartbeat(t(0));
      await subject.repo.save(c);

      const found = await subject.repo.find(deviceId);

      expect(found).toMatchObject({
        deviceId,
        tenantId,
        status: 'ONLINE',
        lastSeenAt: t(0),
        changedAt: t(0),
        version: 1,
      });
      expect(await subject.outbox()).toEqual([{ deviceId, status: 'ONLINE', reason: 'HEARTBEAT' }]);
    });

    it('saves updates of a loaded state', async () => {
      const { deviceId, tenantId } = await subject.newDevice();
      const c = DeviceConnectivity.unknown(deviceId, tenantId);
      c.heartbeat(t(0));
      await subject.repo.save(c);

      const loaded = (await subject.repo.find(deviceId))!;
      loaded.disconnected(t(10));
      await subject.repo.save(loaded);

      expect(await subject.repo.find(deviceId)).toMatchObject({ status: 'OFFLINE', version: 2 });
      expect((await subject.outbox()).map((o) => o.reason)).toEqual(['HEARTBEAT', 'DISCONNECTED']);
    });

    it('rejects a save based on an outdated read, writing neither state nor events', async () => {
      const { deviceId, tenantId } = await subject.newDevice();
      const first = DeviceConnectivity.unknown(deviceId, tenantId);
      first.heartbeat(t(0));
      await subject.repo.save(first);

      const a = (await subject.repo.find(deviceId))!;
      const b = (await subject.repo.find(deviceId))!;
      a.heartbeat(t(5));
      await subject.repo.save(a);
      b.disconnected(t(6));

      await expect(subject.repo.save(b)).rejects.toBeInstanceOf(ConcurrencyConflictError);
      expect(await subject.repo.find(deviceId)).toMatchObject({ status: 'ONLINE', version: 2 });
      expect(await subject.outbox()).toHaveLength(1);
    });

    it('rejects creating a state that someone else created first', async () => {
      const { deviceId, tenantId } = await subject.newDevice();
      const a = DeviceConnectivity.unknown(deviceId, tenantId);
      const b = DeviceConnectivity.unknown(deviceId, tenantId);
      a.heartbeat(t(0));
      b.heartbeat(t(1));
      await subject.repo.save(a);

      await expect(subject.repo.save(b)).rejects.toBeInstanceOf(ConcurrencyConflictError);
    });

    it('lists ONLINE devices silent since a cutoff, oldest first, up to a limit', async () => {
      const save = async (lastSeen: number, offline = false) => {
        const { deviceId, tenantId } = await subject.newDevice();
        const c = DeviceConnectivity.unknown(deviceId, tenantId);
        c.heartbeat(t(lastSeen));
        if (offline) c.disconnected(t(lastSeen + 1));
        await subject.repo.save(c);
        return deviceId;
      };
      const oldest = await save(0);
      const older = await save(10);
      await save(20);
      await save(5, true); // offline already
      await save(40); // seen after the cutoff

      const silent = await subject.repo.findOnlineSilentSince(t(30), 2);

      expect(silent.map((c) => c.deviceId)).toEqual([oldest, older]);
    });
  });
}
