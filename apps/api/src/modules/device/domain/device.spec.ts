import { ConflictError, ValidationError } from '../../../shared/errors/domain-error.js';
import { Device } from './device.js';
import { SensorId } from './sensor-id.js';

const now = new Date('2026-12-05T10:00:00Z');
const register = () =>
  Device.register({
    tenantId: 't-1',
    sensorId: SensorId.create('temp_sensor_01'),
    name: 'Cold room',
  });

describe('Device', () => {
  it('registers as active, without credentials or permissions', () => {
    const device = register();

    expect(device).toMatchObject({
      tenantId: 't-1',
      name: 'Cold room',
      status: 'ACTIVE',
      credentialsIssuedAt: null,
    });
    expect(device.permittedUserIds).toEqual([]);
  });

  it('derives its MQTT topics from tenant and sensor', () => {
    expect(register().topics).toEqual({
      prefix: 't/t-1/d/temp_sensor_01',
      telemetry: 't/t-1/d/temp_sensor_01/telemetry',
      heartbeat: 't/t-1/d/temp_sensor_01/heartbeat',
      status: 't/t-1/d/temp_sensor_01/status',
    });
  });

  it.each(['', 'x'.repeat(101)])('rejects name %j', (name) => {
    expect(() =>
      Device.register({ tenantId: 't-1', sensorId: SensorId.create('abc'), name }),
    ).toThrow(ValidationError);
  });

  it('records when credentials were issued', () => {
    const device = register();

    device.markCredentialsIssued(now);

    expect(device.credentialsIssuedAt).toEqual(now);
  });

  it('replaces the set of permitted users, without duplicates', () => {
    const device = register();

    device.setPermittedUsers(['u-1', 'u-2', 'u-1']);
    device.setPermittedUsers(['u-2', 'u-3']);

    expect(device.permittedUserIds).toEqual(['u-2', 'u-3']);
  });

  it('can be deactivated once; a deactivated device gets no new credentials', () => {
    const device = register();

    expect(device.deactivate(now)).toBe(true);
    expect(device.deactivate(now)).toBe(false);
    expect(device.status).toBe('DEACTIVATED');
    expect(() => device.markCredentialsIssued(now)).toThrow(ConflictError);
  });
});
