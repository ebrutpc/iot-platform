import { ConflictError } from '../../../../shared/errors/domain-error.js';
import type { DeviceRepository } from '../../application/ports.js';
import { Device } from '../../domain/device.js';
import { SensorId } from '../../domain/sensor-id.js';

const TENANT_A = '00000000-0000-4000-8000-00000000000a';
const TENANT_B = '00000000-0000-4000-8000-00000000000b';
const USER_1 = '00000000-0000-4000-8000-000000000001';
const USER_2 = '00000000-0000-4000-8000-000000000002';

const device = (tenantId: string, sensorId: string) =>
  Device.register({ tenantId, sensorId: SensorId.create(sensorId), name: sensorId });

/** Behaviour every DeviceRepository must have (in-memory fake and PostgreSQL). */
export function describeDeviceRepository(name: string, setup: () => Promise<DeviceRepository>) {
  describe(`device repository: ${name}`, () => {
    let repo: DeviceRepository;

    beforeEach(async () => {
      repo = await setup();
    });

    it('round-trips a device with its state and permissions', async () => {
      const d = device(TENANT_A, 'temp_sensor_01');
      d.setPermittedUsers([USER_1, USER_2]);
      d.markCredentialsIssued(new Date('2026-12-05T10:00:00.000Z'));
      await repo.save(d);

      const found = await repo.findById(d.id);

      expect(found).toMatchObject({
        id: d.id,
        tenantId: TENANT_A,
        name: 'temp_sensor_01',
        status: 'ACTIVE',
        credentialsIssuedAt: new Date('2026-12-05T10:00:00.000Z'),
        createdAt: d.createdAt,
      });
      expect(found?.sensorId.value).toBe('temp_sensor_01');
      expect([...found!.permittedUserIds].sort()).toEqual([USER_1, USER_2]);
      expect((await repo.findBySensorId('temp_sensor_01'))?.id).toBe(d.id);
      expect(await repo.findBySensorId('nope')).toBeNull();
    });

    it('persists permission changes and deactivation', async () => {
      const d = device(TENANT_A, 'dock_1');
      d.setPermittedUsers([USER_1]);
      await repo.save(d);
      d.setPermittedUsers([USER_2]);
      d.deactivate(new Date('2026-12-05T11:00:00.000Z'));
      await repo.save(d);

      const found = await repo.findById(d.id);

      expect(found?.permittedUserIds).toEqual([USER_2]);
      expect(found?.status).toBe('DEACTIVATED');
      expect(found?.deactivatedAt).toEqual(new Date('2026-12-05T11:00:00.000Z'));
    });

    it('treats an id that is not a UUID as unknown', async () => {
      await expect(repo.findById('not-a-uuid')).resolves.toBeNull();
    });

    it('rejects a second device with the same sensor id', async () => {
      await repo.save(device(TENANT_A, 'dup_1'));

      await expect(repo.save(device(TENANT_B, 'dup_1'))).rejects.toBeInstanceOf(ConflictError);
    });

    it('lists by tenant and by permitted user, page by page', async () => {
      const a1 = device(TENANT_A, 'a_1');
      const a2 = device(TENANT_A, 'a_2');
      const b1 = device(TENANT_B, 'b_1');
      a2.setPermittedUsers([USER_1]);
      for (const d of [a1, a2, b1]) await repo.save(d);

      const tenantA = await repo.list({ tenantId: TENANT_A }, { first: 10 });
      const forUser = await repo.list(
        { tenantId: TENANT_A, permittedUserId: USER_1 },
        { first: 10 },
      );
      const firstPage = await repo.list({}, { first: 2 });
      const secondPage = await repo.list({}, { first: 2, after: firstPage.endCursor });

      expect(tenantA.items.map((d) => d.id).sort()).toEqual([a1.id, a2.id].sort());
      expect(forUser.items.map((d) => d.id)).toEqual([a2.id]);
      expect(firstPage.hasNextPage).toBe(true);
      expect(secondPage.items).toHaveLength(1);
      expect(secondPage.hasNextPage).toBe(false);
    });

    it('lists the ids of the devices a user was given access to', async () => {
      const a1 = device(TENANT_A, 'p_1');
      const a2 = device(TENANT_A, 'p_2');
      a1.setPermittedUsers([USER_1, USER_2]);
      a2.setPermittedUsers([USER_2]);
      for (const d of [a1, a2]) await repo.save(d);

      expect(await repo.listIdsPermittedTo(USER_1)).toEqual([a1.id]);
      expect((await repo.listIdsPermittedTo(USER_2)).sort()).toEqual([a1.id, a2.id].sort());
      expect(await repo.listIdsPermittedTo('00000000-0000-4000-8000-000000000009')).toEqual([]);
    });
  });
}
