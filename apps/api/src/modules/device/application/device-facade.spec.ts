import { createDeviceKit } from './testing/device-test-kit.js';

/** The device module's public API, as other modules (ingestion, telemetry, realtime) see it. */
describe('DeviceFacade', () => {
  async function setup() {
    const kit = createDeviceKit();
    const device = await kit.registerDevice.execute(kit.actors.acmeAdmin, {
      sensorId: 'temp_sensor_01',
      name: 'Cold room',
    });
    await kit.setPermissions.execute(kit.actors.acmeAdmin, device.id, ['acme-u1']);
    return { kit, device };
  }

  it('resolves a sensor id to its device and tenant (ingestion: "whose sensor is this?")', async () => {
    const { kit, device } = await setup();

    await expect(kit.facade.findBySensorId('temp_sensor_01')).resolves.toEqual({
      deviceId: device.id,
      tenantId: 'acme',
      sensorId: 'temp_sensor_01',
      active: true,
    });
    await expect(kit.facade.findBySensorId('unknown')).resolves.toBeNull();
  });

  it('reports deactivated devices as inactive', async () => {
    const { kit, device } = await setup();
    await kit.deactivateDevice.execute(kit.actors.acmeAdmin, device.id);

    await expect(kit.facade.findBySensorId('temp_sensor_01')).resolves.toMatchObject({
      active: false,
    });
  });

  it('answers "may this principal see this device?" with the device policy', async () => {
    const { kit, device } = await setup();
    const { acmeUser, acmeOtherUser, globexAdmin, acmeAdmin } = kit.actors;

    await expect(kit.facade.canView(acmeUser, device.id)).resolves.toBe(true);
    await expect(kit.facade.canView(acmeAdmin, device.id)).resolves.toBe(true);
    await expect(kit.facade.canView(acmeOtherUser, device.id)).resolves.toBe(false);
    await expect(kit.facade.canView(globexAdmin, device.id)).resolves.toBe(false);
    await expect(kit.facade.canView(acmeAdmin, 'missing')).resolves.toBe(false);
  });
});
