/** Where a telemetry message came from, according to its MQTT topic. */
export interface TelemetrySource {
  readonly tenantId: string;
  readonly sensorId: string;
}

// t/<tenantId>/d/<sensorId>/telemetry: the layout the device module grants devices.
const TELEMETRY_TOPIC = /^t\/([^/]+)\/d\/([^/]+)\/telemetry$/;

export function parseTelemetryTopic(topic: string): TelemetrySource | null {
  const [, tenantId, sensorId] = TELEMETRY_TOPIC.exec(topic) ?? [];
  return tenantId && sensorId ? { tenantId, sensorId } : null;
}
