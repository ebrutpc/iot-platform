import type { Principal } from '../../../../shared/auth/principal.js';
import { DeviceFacade } from '../device-facade.js';
import { DeactivateDevice } from '../use-cases/deactivate-device.js';
import { GetDevice } from '../use-cases/get-device.js';
import { IssueDeviceCredentials } from '../use-cases/issue-device-credentials.js';
import { ListDevices } from '../use-cases/list-devices.js';
import { RegisterDevice } from '../use-cases/register-device.js';
import { SetDevicePermissions } from '../use-cases/set-device-permissions.js';
import {
  FakeBrokerCredentials,
  FakeIdentityLookup,
  InMemoryDeviceRepository,
} from './in-memory-adapters.js';

export const MQTT_PUBLIC_URL = 'mqtts://mqtt.test:8883';

/** Two tenants with an admin and two users each, and every device use case. */
export function createDeviceKit() {
  const devices = new InMemoryDeviceRepository();
  const broker = new FakeBrokerCredentials();
  const identity = new FakeIdentityLookup();
  identity.tenants.set('acme', ['acme-admin', 'acme-u1', 'acme-u2']);
  identity.tenants.set('globex', ['globex-admin', 'globex-u1']);
  const clock = { now: () => new Date('2026-12-05T10:00:00Z') };
  const settings = { mqttPublicUrl: MQTT_PUBLIC_URL };

  const principal = (userId: string, tenantId: string | null, role: Principal['role']) => ({
    userId,
    tenantId,
    role,
  });

  return {
    devices,
    broker,
    identity,
    actors: {
      systemAdmin: principal('root', null, 'SYSTEM_ADMIN'),
      acmeAdmin: principal('acme-admin', 'acme', 'COMPANY_ADMIN'),
      acmeUser: principal('acme-u1', 'acme', 'USER'),
      acmeOtherUser: principal('acme-u2', 'acme', 'USER'),
      globexAdmin: principal('globex-admin', 'globex', 'COMPANY_ADMIN'),
    } satisfies Record<string, Principal>,
    registerDevice: new RegisterDevice(devices, identity),
    listDevices: new ListDevices(devices),
    getDevice: new GetDevice(devices),
    issueCredentials: new IssueDeviceCredentials(devices, broker, clock, settings),
    setPermissions: new SetDevicePermissions(devices, identity),
    deactivateDevice: new DeactivateDevice(devices, broker, clock),
    facade: new DeviceFacade(devices),
  };
}
