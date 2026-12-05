import {
  DEVICE_CONNECTIVITY_CHANGED_V1,
  DEVICE_PRESENCE_V1,
  DeviceConnectivityChangedV1,
  DevicePresenceV1,
} from './device.v1.js';

const presence = {
  eventId: '0b7e6a52-8f2b-4c55-9b0e-2b8f7a1c9d10',
  tenantId: '6a1c1f2e-0d3b-4c6e-8f1a-9b2c3d4e5f60',
  deviceId: '1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9',
  sensorId: 'temp_sensor_01',
  kind: 'HEARTBEAT',
  observedAt: '2026-12-05T10:00:00.000Z',
};

describe('device contracts v1', () => {
  it('names the topics with their version', () => {
    expect(DEVICE_PRESENCE_V1).toBe('device.presence.v1');
    expect(DEVICE_CONNECTIVITY_CHANGED_V1).toBe('device.connectivity-changed.v1');
  });

  it('carries presence signals: heartbeats and disconnects (MQTT last will)', () => {
    expect(DevicePresenceV1.parse(presence)).toEqual(presence);
    expect(DevicePresenceV1.parse({ ...presence, kind: 'DISCONNECTED' }).kind).toBe('DISCONNECTED');
    expect(() => DevicePresenceV1.parse({ ...presence, kind: 'SLEEPING' })).toThrow();
  });

  it('describes a connectivity change with its cause', () => {
    const change = {
      eventId: presence.eventId,
      tenantId: presence.tenantId,
      deviceId: presence.deviceId,
      status: 'OFFLINE',
      previousStatus: 'ONLINE',
      reason: 'TIMEOUT',
      changedAt: '2026-12-05T10:02:00.000Z',
      lastSeenAt: '2026-12-05T10:00:00.000Z',
    };

    expect(DeviceConnectivityChangedV1.parse(change)).toEqual(change);
    expect(() => DeviceConnectivityChangedV1.parse({ ...change, status: 'UNKNOWN' })).toThrow();
  });
});
