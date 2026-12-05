import { parseTelemetryTopic } from './telemetry-topic.js';

describe('parseTelemetryTopic', () => {
  it('reads tenant and sensor from t/<tenantId>/d/<sensorId>/telemetry', () => {
    expect(parseTelemetryTopic('t/tenant-1/d/temp_sensor_01/telemetry')).toEqual({
      tenantId: 'tenant-1',
      sensorId: 'temp_sensor_01',
    });
  });

  it.each([
    't/tenant-1/d/temp_sensor_01/heartbeat',
    't/tenant-1/d/temp_sensor_01',
    't/tenant-1/d//telemetry',
    't//d/temp_sensor_01/telemetry',
    'x/tenant-1/d/temp_sensor_01/telemetry',
    't/tenant-1/d/a/b/telemetry',
  ])('rejects %j', (topic) => {
    expect(parseTelemetryTopic(topic)).toBeNull();
  });
});
