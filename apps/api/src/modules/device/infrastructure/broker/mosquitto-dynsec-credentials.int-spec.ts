import type { MqttClient } from 'mqtt';
import {
  BROKER_ADMIN as ADMIN,
  connectDevice as connect,
  publish,
  startMosquitto,
} from '../../../../../test/support/mosquitto.js';
import { MosquittoDynsecCredentials } from './mosquitto-dynsec-credentials.js';

describe('MosquittoDynsecCredentials (real broker)', () => {
  let broker: Awaited<ReturnType<typeof startMosquitto>>['container'];
  let url: string;
  let credentials: MosquittoDynsecCredentials;
  const open: MqttClient[] = [];

  beforeAll(async () => {
    ({ container: broker, url } = await startMosquitto());
    credentials = new MosquittoDynsecCredentials({ url, ...ADMIN });
  });

  afterEach(async () => {
    await Promise.all(open.splice(0).map((c) => c.endAsync(true)));
  });

  afterAll(async () => {
    await credentials.close();
    await broker.stop();
  });

  const device = async (username: string, password: string) => {
    const client = await connect(url, username, password);
    open.push(client);
    return client;
  };

  it('lets a device publish below its own prefix and nowhere else', async () => {
    await credentials.grant('sensor_a', 'password-a-123', 't/tenant-1/d/sensor_a');

    const client = await device('sensor_a', 'password-a-123');

    await expect(publish(client, 't/tenant-1/d/sensor_a/telemetry')).resolves.toBeUndefined();
    await expect(publish(client, 't/tenant-2/d/sensor_a/telemetry')).rejects.toThrow(
      /not authori[sz]ed/i,
    );
    await expect(publish(client, 't/tenant-1/d/sensor_b/telemetry')).rejects.toThrow(
      /not authori[sz]ed/i,
    );
  });

  it('rotates: granting again replaces the password', async () => {
    await credentials.grant('sensor_r', 'old-password-123', 't/tenant-1/d/sensor_r');
    await credentials.grant('sensor_r', 'new-password-456', 't/tenant-1/d/sensor_r');

    await expect(device('sensor_r', 'old-password-123')).rejects.toThrow(/not authori[sz]ed/i);
    await expect(device('sensor_r', 'new-password-456')).resolves.toBeDefined();
  });

  it('revokes: the device can no longer connect; revoking again is harmless', async () => {
    await credentials.grant('sensor_x', 'password-x-123', 't/tenant-1/d/sensor_x');

    await credentials.revoke('sensor_x');
    await credentials.revoke('sensor_x');
    await credentials.revoke('never-existed');

    await expect(device('sensor_x', 'password-x-123')).rejects.toThrow(/not authori[sz]ed/i);
  });

  it('disconnects a connected device when it is revoked', async () => {
    await credentials.grant('sensor_k', 'password-k-123', 't/tenant-1/d/sensor_k');
    const client = await device('sensor_k', 'password-k-123');
    const closed = new Promise<void>((resolve) => client.once('close', () => resolve()));

    await credentials.revoke('sensor_k');

    await expect(closed).resolves.toBeUndefined();
  });
});
