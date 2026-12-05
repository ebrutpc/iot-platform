import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../../../shared/errors/domain-error.js';
import { createDeviceKit, MQTT_PUBLIC_URL } from '../testing/device-test-kit.js';

async function withDevice() {
  const kit = createDeviceKit();
  const device = await kit.registerDevice.execute(kit.actors.acmeAdmin, {
    sensorId: 'temp_sensor_01',
    name: 'Cold room',
  });
  return { kit, device };
}

describe('RegisterDevice', () => {
  it('registers a device in the company admin’s tenant', async () => {
    const { device } = await withDevice();

    expect(device).toMatchObject({ tenantId: 'acme', status: 'ACTIVE' });
    expect(device.sensorId.value).toBe('temp_sensor_01');
  });

  it('lets a system admin register into a named, existing tenant', async () => {
    const kit = createDeviceKit();
    const { systemAdmin } = kit.actors;

    const device = await kit.registerDevice.execute(systemAdmin, {
      tenantId: 'globex',
      sensorId: 'g1x',
      name: 'Dock',
    });

    expect(device.tenantId).toBe('globex');
    await expect(
      kit.registerDevice.execute(systemAdmin, { tenantId: 'nope', sensorId: 'n1x', name: 'x' }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      kit.registerDevice.execute(systemAdmin, { sensorId: 'n2x', name: 'x' }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('keeps company admins inside their tenant and users out', async () => {
    const kit = createDeviceKit();

    await expect(
      kit.registerDevice.execute(kit.actors.acmeAdmin, {
        tenantId: 'globex',
        sensorId: 'abc',
        name: 'x',
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      kit.registerDevice.execute(kit.actors.acmeUser, { sensorId: 'abc', name: 'x' }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('rejects a sensor id that is already registered anywhere (it is the MQTT username)', async () => {
    const { kit } = await withDevice();

    await expect(
      kit.registerDevice.execute(kit.actors.globexAdmin, { sensorId: 'temp_sensor_01', name: 'x' }),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('ListDevices and GetDevice', () => {
  it('shows a user only the devices they were given', async () => {
    const { kit, device } = await withDevice();
    await kit.registerDevice.execute(kit.actors.acmeAdmin, { sensorId: 'other_1', name: 'Other' });
    await kit.setPermissions.execute(kit.actors.acmeAdmin, device.id, ['acme-u1']);

    const mine = await kit.listDevices.execute(kit.actors.acmeUser, { first: 10 });
    const theirs = await kit.listDevices.execute(kit.actors.acmeOtherUser, { first: 10 });

    expect(mine.items.map((d) => d.id)).toEqual([device.id]);
    expect(theirs.items).toEqual([]);
  });

  it('shows a company admin all devices of their tenant and nothing of others', async () => {
    const { kit } = await withDevice();

    const acme = await kit.listDevices.execute(kit.actors.acmeAdmin, { first: 10 });
    const globex = await kit.listDevices.execute(kit.actors.globexAdmin, { first: 10 });

    expect(acme.items).toHaveLength(1);
    expect(globex.items).toHaveLength(0);
  });

  it('answers NOT_FOUND for a device the caller may not see', async () => {
    const { kit, device } = await withDevice();

    await expect(kit.getDevice.execute(kit.actors.globexAdmin, device.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(kit.getDevice.execute(kit.actors.acmeUser, device.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});

describe('IssueDeviceCredentials', () => {
  it('creates the broker client and returns the password once, with connection details', async () => {
    const { kit, device } = await withDevice();

    const issued = await kit.issueCredentials.execute(kit.actors.acmeAdmin, device.id);

    expect(issued).toMatchObject({
      username: 'temp_sensor_01',
      brokerUrl: MQTT_PUBLIC_URL,
      topics: { telemetry: 't/acme/d/temp_sensor_01/telemetry' },
    });
    expect(issued.password.length).toBeGreaterThanOrEqual(32);
    expect(kit.broker.clients.get('temp_sensor_01')).toEqual({
      password: issued.password,
      topicPrefix: 't/acme/d/temp_sensor_01',
    });
    expect((await kit.devices.findById(device.id))?.credentialsIssuedAt).not.toBeNull();
  });

  it('rotates: issuing again replaces the password', async () => {
    const { kit, device } = await withDevice();

    const first = await kit.issueCredentials.execute(kit.actors.acmeAdmin, device.id);
    const second = await kit.issueCredentials.execute(kit.actors.acmeAdmin, device.id);

    expect(second.password).not.toBe(first.password);
    expect(kit.broker.clients.get('temp_sensor_01')?.password).toBe(second.password);
  });

  it('does not record issued credentials if the broker refused them', async () => {
    const { kit, device } = await withDevice();
    kit.broker.failNext = true;

    await expect(kit.issueCredentials.execute(kit.actors.acmeAdmin, device.id)).rejects.toThrow(
      'broker unavailable',
    );
    expect((await kit.devices.findById(device.id))?.credentialsIssuedAt).toBeNull();
  });

  it('is for managers only, and not for deactivated devices', async () => {
    const { kit, device } = await withDevice();
    await kit.setPermissions.execute(kit.actors.acmeAdmin, device.id, ['acme-u1']);

    await expect(
      kit.issueCredentials.execute(kit.actors.acmeUser, device.id),
    ).rejects.toBeInstanceOf(ForbiddenError);

    await kit.deactivateDevice.execute(kit.actors.acmeAdmin, device.id);
    await expect(
      kit.issueCredentials.execute(kit.actors.acmeAdmin, device.id),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('SetDevicePermissions', () => {
  it('grants access to users of the device’s tenant only', async () => {
    const { kit, device } = await withDevice();

    await expect(
      kit.setPermissions.execute(kit.actors.acmeAdmin, device.id, ['acme-u1', 'globex-u1']),
    ).rejects.toBeInstanceOf(ValidationError);

    const updated = await kit.setPermissions.execute(kit.actors.acmeAdmin, device.id, [
      'acme-u1',
      'acme-u2',
    ]);
    expect(updated.permittedUserIds).toEqual(['acme-u1', 'acme-u2']);
  });

  it('hides other tenants’ devices from company admins', async () => {
    const { kit, device } = await withDevice();

    await expect(
      kit.setPermissions.execute(kit.actors.globexAdmin, device.id, []),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('DeactivateDevice', () => {
  it('deactivates and removes the broker client, idempotently', async () => {
    const { kit, device } = await withDevice();
    await kit.issueCredentials.execute(kit.actors.acmeAdmin, device.id);

    const first = await kit.deactivateDevice.execute(kit.actors.acmeAdmin, device.id);
    const again = await kit.deactivateDevice.execute(kit.actors.acmeAdmin, device.id);

    expect(first.status).toBe('DEACTIVATED');
    expect(again.status).toBe('DEACTIVATED');
    expect(kit.broker.clients.has('temp_sensor_01')).toBe(false);
  });
});
