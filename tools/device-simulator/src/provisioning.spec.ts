import { provisionDevices, type GraphqlRequest } from './provisioning.js';

/** A fake API: existing devices by sensor id, records registrations. */
function fakeApi(existing: Record<string, string>) {
  const registered: { sensorId: string; tenantId?: string }[] = [];
  const request: GraphqlRequest = async (query, variables = {}) => {
    if (query.includes('devices(')) {
      const nodes = Object.entries(existing).map(([sensorId, id]) => ({ id, sensorId }));
      return { devices: { nodes, pageInfo: { hasNextPage: false, endCursor: null } } };
    }
    if (query.includes('registerDevice')) {
      const input = variables.input as { sensorId: string; tenantId?: string };
      registered.push(input);
      return { registerDevice: { id: `new-${input.sensorId}`, sensorId: input.sensorId } };
    }
    if (query.includes('issueDeviceCredentials')) {
      return {
        issueDeviceCredentials: {
          username: `user-${String(variables.deviceId)}`,
          password: 'pw',
          brokerUrl: 'mqtts://localhost:8883',
          topics: { telemetry: 'tel', heartbeat: 'hb', status: 'st' },
          device: { sensorId: 'ignored' },
        },
      };
    }
    throw new Error(`unexpected query ${query}`);
  };
  return { request, registered };
}

describe('provisionDevices', () => {
  it('registers missing devices, reuses existing ones, and issues fresh credentials', async () => {
    const api = fakeApi({ sim_sensor_01: 'd1' });

    const devices = await provisionDevices(api.request, { prefix: 'sim_sensor', count: 2 });

    expect(api.registered).toEqual([
      { sensorId: 'sim_sensor_02', name: 'Simulated sim_sensor_02' },
    ]);
    expect(devices.map((d) => [d.sensorId, d.username])).toEqual([
      ['sim_sensor_01', 'user-d1'],
      ['sim_sensor_02', 'user-new-sim_sensor_02'],
    ]);
    expect(devices[0]).toMatchObject({
      brokerUrl: 'mqtts://localhost:8883',
      topics: { telemetry: 'tel', heartbeat: 'hb', status: 'st' },
    });
  });

  it('registers into the given tenant (system admins)', async () => {
    const api = fakeApi({});
    await provisionDevices(api.request, { prefix: 'x', count: 1, tenantId: 't9' });
    expect(api.registered[0]).toMatchObject({ tenantId: 't9' });
  });
});
