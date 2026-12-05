import { parseDeviceTopic } from './device-topic.js';

describe('parseDeviceTopic', () => {
  it.each(['telemetry', 'heartbeat', 'status'] as const)(
    'reads tenant, sensor and channel from t/<tenantId>/d/<sensorId>/%s',
    (channel) => {
      expect(parseDeviceTopic(`t/tenant-1/d/temp_sensor_01/${channel}`)).toEqual({
        tenantId: 'tenant-1',
        sensorId: 'temp_sensor_01',
        channel,
      });
    },
  );

  it.each([
    't/tenant-1/d/temp_sensor_01/firmware',
    't/tenant-1/d/temp_sensor_01',
    't/tenant-1/d//telemetry',
    't//d/temp_sensor_01/telemetry',
    'x/tenant-1/d/temp_sensor_01/telemetry',
    't/tenant-1/d/a/b/telemetry',
  ])('rejects %j', (topic) => {
    expect(parseDeviceTopic(topic)).toBeNull();
  });
});
