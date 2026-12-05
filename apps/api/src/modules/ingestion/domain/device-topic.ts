/** What a device publishes on: readings, signs of life, and its status (incl. its last will). */
export type DeviceChannel = 'telemetry' | 'heartbeat' | 'status';

/** Where a message came from, according to its MQTT topic. */
export interface DeviceTopic {
  readonly tenantId: string;
  readonly sensorId: string;
  readonly channel: DeviceChannel;
}

// t/<tenantId>/d/<sensorId>/<channel>: the layout the device module grants devices.
const DEVICE_TOPIC = /^t\/([^/]+)\/d\/([^/]+)\/(telemetry|heartbeat|status)$/;

export function parseDeviceTopic(topic: string): DeviceTopic | null {
  const [, tenantId, sensorId, channel] = DEVICE_TOPIC.exec(topic) ?? [];
  return tenantId && sensorId && channel
    ? { tenantId, sensorId, channel: channel as DeviceChannel }
    : null;
}
