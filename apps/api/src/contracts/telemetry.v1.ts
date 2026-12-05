import { z } from 'zod';

/*
 * Telemetry events, version 1. Published by the ingestion module, consumed by
 * telemetry (storage) and realtime (live push). Producers and consumers depend
 * on this file, never on each other.
 *
 * Evolution: add optional fields freely; anything breaking gets a new topic
 * (telemetry.raw.v2) that is produced alongside v1 until consumers have moved.
 */

/** A validated reading from a known, active device. Message key: sensorId. */
export const TELEMETRY_RAW_V1 = 'telemetry.raw.v1';
/** A message that was refused, with the reason (quarantine, for inspection and replay). */
export const TELEMETRY_INVALID_V1 = 'telemetry.invalid.v1';

export const TelemetryReceivedV1 = z.object({
  eventId: z.uuid(),
  tenantId: z.string().min(1),
  deviceId: z.string().min(1),
  sensorId: z.string().min(1),
  /** When the device measured it (device clock). */
  measuredAt: z.iso.datetime(),
  /** When the platform received it. */
  receivedAt: z.iso.datetime(),
  /** °C */
  temperature: z.number(),
  /** relative humidity, % */
  humidity: z.number(),
});
export type TelemetryReceivedV1 = z.infer<typeof TelemetryReceivedV1>;

export const TELEMETRY_REJECTION_REASONS = [
  'INVALID_TOPIC',
  'UNKNOWN_DEVICE',
  'TENANT_MISMATCH',
  'DEVICE_INACTIVE',
  'PAYLOAD_TOO_LARGE',
  'MALFORMED_JSON',
  'SCHEMA_VIOLATION',
  'OUT_OF_RANGE',
  'TIMESTAMP_IN_FUTURE',
  'SENSOR_MISMATCH',
] as const;

export const TelemetryRejectedV1 = z.object({
  eventId: z.uuid(),
  receivedAt: z.iso.datetime(),
  /** MQTT topic the message arrived on. */
  topic: z.string(),
  /** Null when the sending device could not be resolved. */
  tenantId: z.string().nullable(),
  deviceId: z.string().nullable(),
  reason: z.enum(TELEMETRY_REJECTION_REASONS),
  detail: z.string(),
  /** The original payload as text (lossy for binary, truncated when large). */
  payload: z.string(),
});
export type TelemetryRejectedV1 = z.infer<typeof TelemetryRejectedV1>;
