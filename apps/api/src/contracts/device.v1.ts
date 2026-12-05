import { z } from 'zod';

/*
 * Device events, version 1.
 *
 * device.presence.v1: published by ingestion from MQTT (heartbeats and the
 * last will a device's broker connection leaves behind), consumed by the
 * device module. Heartbeats and disconnects share one topic and one key
 * (sensorId) so that they stay in order per device.
 *
 * device.connectivity-changed.v1: published by the device module (through its
 * outbox) when a device goes online or offline. Key: deviceId.
 */

export const DEVICE_PRESENCE_V1 = 'device.presence.v1';
export const DEVICE_CONNECTIVITY_CHANGED_V1 = 'device.connectivity-changed.v1';

export const DevicePresenceV1 = z.object({
  eventId: z.uuid(),
  tenantId: z.string().min(1),
  deviceId: z.string().min(1),
  sensorId: z.string().min(1),
  /** HEARTBEAT: the device is alive. DISCONNECTED: its connection dropped (MQTT last will). */
  kind: z.enum(['HEARTBEAT', 'DISCONNECTED']),
  /** When the platform received the signal (device clocks are not trusted for liveness). */
  observedAt: z.iso.datetime(),
});
export type DevicePresenceV1 = z.infer<typeof DevicePresenceV1>;

export const DeviceConnectivityChangedV1 = z.object({
  eventId: z.uuid(),
  tenantId: z.string().min(1),
  deviceId: z.string().min(1),
  status: z.enum(['ONLINE', 'OFFLINE']),
  previousStatus: z.enum(['UNKNOWN', 'ONLINE', 'OFFLINE']),
  /** HEARTBEAT: came (back) online. DISCONNECTED: last will. TIMEOUT: silent for too long. */
  reason: z.enum(['HEARTBEAT', 'DISCONNECTED', 'TIMEOUT']),
  changedAt: z.iso.datetime(),
  lastSeenAt: z.iso.datetime(),
});
export type DeviceConnectivityChangedV1 = z.infer<typeof DeviceConnectivityChangedV1>;
