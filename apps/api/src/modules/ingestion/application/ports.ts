import type { DevicePresenceV1 } from '../../../contracts/device.v1.js';
import type { TelemetryReceivedV1, TelemetryRejectedV1 } from '../../../contracts/telemetry.v1.js';

/*
 * Ports of the ingestion module. Adapters live in ../infrastructure and are
 * bound in ingestion.module.ts.
 */

/** A message as it arrived from the broker. */
export interface InboundMessage {
  readonly topic: string;
  readonly payload: Uint8Array;
}

/** What ingestion needs to know about the sender. */
export interface KnownDevice {
  readonly deviceId: string;
  readonly tenantId: string;
  readonly active: boolean;
}

/** Consumer-defined view of the device registry (implemented over DeviceFacade). */
export interface DeviceDirectory {
  findBySensorId(sensorId: string): Promise<KnownDevice | null>;
}

/** Resolves once the event is durably stored by the event bus. */
export interface IngestionEventPublisher {
  publishReceived(event: TelemetryReceivedV1): Promise<void>;
  publishRejected(event: TelemetryRejectedV1): Promise<void>;
  publishPresence(event: DevicePresenceV1): Promise<void>;
}

export interface Clock {
  now(): Date;
}

export const DEVICE_DIRECTORY = Symbol('DeviceDirectory');
export const INGESTION_EVENT_PUBLISHER = Symbol('IngestionEventPublisher');
export const INGESTION_CLOCK = Symbol('IngestionClock');
