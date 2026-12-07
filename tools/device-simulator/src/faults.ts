import type { Random } from './random.js';

/** The ways a broken device can get a message wrong; each is rejected differently. */
export const INVALID_KINDS = [
  'MALFORMED_JSON',
  'SCHEMA_VIOLATION',
  'OUT_OF_RANGE',
  'TIMESTAMP_IN_FUTURE',
] as const;
export type InvalidKind = (typeof INVALID_KINDS)[number];

export function invalidPayload(kind: InvalidKind, sensorId: string, now: Date): string {
  const timestamp = Math.floor(now.getTime() / 1000);
  switch (kind) {
    case 'MALFORMED_JSON':
      return `{"sensor_id": "${sensorId}", "temperature": 2`;
    case 'SCHEMA_VIOLATION':
      return JSON.stringify({ sensor_id: sensorId, timestamp, humidity: 50 });
    case 'OUT_OF_RANGE':
      return JSON.stringify({ sensor_id: sensorId, timestamp, temperature: 480, humidity: 50 });
    case 'TIMESTAMP_IN_FUTURE':
      return JSON.stringify({
        sensor_id: sensorId,
        timestamp: timestamp + 3600,
        temperature: 22,
        humidity: 50,
      });
  }
}

export function shouldSendInvalid(random: Random, rate: number): boolean {
  return random() < rate;
}

export function pickInvalidKind(random: Random): InvalidKind {
  return INVALID_KINDS[Math.floor(random() * INVALID_KINDS.length)] ?? 'MALFORMED_JSON';
}
