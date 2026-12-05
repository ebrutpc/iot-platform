import { accept, refuse, type Checked } from './rejection.js';

/** A validated measurement, as the device reported it. */
export interface TelemetryReading {
  readonly sensorId: string;
  readonly measuredAt: Date;
  readonly temperature: number;
  readonly humidity: number;
}

export const PAYLOAD_LIMITS = {
  /** A reading is ~100 bytes; anything far larger is not a reading. */
  maxBytes: 1024,
  /** Device clocks drift; readings further in the future than this are refused. */
  maxClockSkewMs: 5 * 60_000,
  /** Physically plausible range of common temperature sensors, in °C. */
  temperature: { min: -55, max: 125 },
  /** Relative humidity, in %. */
  humidity: { min: 0, max: 100 },
} as const;

const NUMERIC_FIELDS = ['timestamp', 'temperature', 'humidity'] as const;

/**
 * Parses a device payload:
 *   {"sensor_id": "temp_sensor_01", "timestamp": 1710772800, "temperature": 25.4, "humidity": 55.2}
 * `timestamp` is Unix time in seconds. Unknown fields are ignored.
 */
export function parseTelemetryPayload(payload: Uint8Array, now: Date): Checked<TelemetryReading> {
  if (payload.byteLength > PAYLOAD_LIMITS.maxBytes) {
    return refuse('PAYLOAD_TOO_LARGE', `payload is ${payload.byteLength} bytes`);
  }

  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder().decode(payload));
  } catch {
    return refuse('MALFORMED_JSON', 'payload is not valid JSON');
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return refuse('SCHEMA_VIOLATION', 'payload must be a JSON object');
  }

  const fields = data as Record<string, unknown>;
  if (typeof fields.sensor_id !== 'string' || fields.sensor_id === '') {
    return refuse('SCHEMA_VIOLATION', 'sensor_id must be a non-empty string');
  }
  for (const name of NUMERIC_FIELDS) {
    if (typeof fields[name] !== 'number' || !Number.isFinite(fields[name])) {
      return refuse('SCHEMA_VIOLATION', `${name} must be a number`);
    }
  }
  const { timestamp, temperature, humidity } = fields as Record<
    (typeof NUMERIC_FIELDS)[number],
    number
  >;

  if (timestamp <= 0) return refuse('SCHEMA_VIOLATION', 'timestamp must be positive');
  const measuredAt = new Date(timestamp * 1000);
  if (measuredAt.getTime() > now.getTime() + PAYLOAD_LIMITS.maxClockSkewMs) {
    return refuse('TIMESTAMP_IN_FUTURE', `timestamp ${timestamp} is in the future`);
  }

  const range = outOfRange({ temperature, humidity });
  if (range) return refuse('OUT_OF_RANGE', range);

  return accept({ sensorId: fields.sensor_id, measuredAt, temperature, humidity });
}

function outOfRange(values: { temperature: number; humidity: number }): string | null {
  for (const name of ['temperature', 'humidity'] as const) {
    const { min, max } = PAYLOAD_LIMITS[name];
    if (values[name] < min || values[name] > max) {
      return `${name} ${values[name]} is outside [${min}, ${max}]`;
    }
  }
  return null;
}
