import { randomBytes } from 'node:crypto';
import { type Principal } from '../../../../shared/auth/principal.js';
import { type Device, type DeviceTopics } from '../../domain/device.js';
import {
  type BrokerCredentials,
  type Clock,
  type DeviceRepository,
  type DeviceSettings,
} from '../ports.js';
import { loadManageableDevice } from '../support/device-access.js';

export interface IssuedDeviceCredentials {
  device: Device;
  brokerUrl: string;
  /** MQTT username (= sensor id); also use it as the client id. */
  username: string;
  /** Returned once; only the broker keeps (a hash of) it. */
  password: string;
  topics: DeviceTopics;
}

export class IssueDeviceCredentials {
  constructor(
    private readonly devices: DeviceRepository,
    private readonly broker: BrokerCredentials,
    private readonly clock: Clock,
    private readonly settings: DeviceSettings,
  ) {}

  /** Issues (or rotates) the device's MQTT password. Old sessions are disconnected. */
  async execute(actor: Principal, id: string): Promise<IssuedDeviceCredentials> {
    const device = await loadManageableDevice(this.devices, actor, id);
    device.markCredentialsIssued(this.clock.now()); // throws if deactivated

    const password = randomBytes(24).toString('base64url');
    await this.broker.grant(device.sensorId.value, password, device.topics.prefix);
    await this.devices.save(device);

    return {
      device,
      brokerUrl: this.settings.mqttPublicUrl,
      username: device.sensorId.value,
      password,
      topics: device.topics,
    };
  }
}
