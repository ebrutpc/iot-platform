import {
  TELEMETRY_INVALID_V1,
  TELEMETRY_RAW_V1,
  TelemetryReceivedV1,
  TelemetryRejectedV1,
} from './telemetry.v1.js';

const received = {
  eventId: '0b7e6a52-8f2b-4c55-9b0e-2b8f7a1c9d10',
  tenantId: '6a1c1f2e-0d3b-4c6e-8f1a-9b2c3d4e5f60',
  deviceId: '1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9',
  sensorId: 'temp_sensor_01',
  measuredAt: '2026-12-05T09:59:00.000Z',
  receivedAt: '2026-12-05T10:00:00.000Z',
  temperature: 25.4,
  humidity: 55.2,
};

describe('telemetry contracts v1', () => {
  it('names the topics with their version', () => {
    expect(TELEMETRY_RAW_V1).toBe('telemetry.raw.v1');
    expect(TELEMETRY_INVALID_V1).toBe('telemetry.invalid.v1');
  });

  it('lets consumers validate a received reading', () => {
    expect(TelemetryReceivedV1.parse(received)).toEqual(received);
    expect(() => TelemetryReceivedV1.parse({ ...received, temperature: '25' })).toThrow();
    expect(() => TelemetryReceivedV1.parse({ ...received, measuredAt: 'yesterday' })).toThrow();
  });

  it('describes a rejected message; device fields are null when it could not be resolved', () => {
    const rejected = {
      eventId: received.eventId,
      receivedAt: received.receivedAt,
      topic: 't/x/d/ghost/telemetry',
      tenantId: null,
      deviceId: null,
      reason: 'UNKNOWN_DEVICE',
      detail: 'no device with sensor id ghost',
      payload: '{}',
    };

    expect(TelemetryRejectedV1.parse(rejected)).toEqual(rejected);
    expect(() => TelemetryRejectedV1.parse({ ...rejected, reason: 'BAD_VIBES' })).toThrow();
  });
});
