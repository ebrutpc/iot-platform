import type { Principal } from '../../../shared/auth/principal.js';
import type { ReadingPoint, Reading } from '../domain/reading.js';
import type { ReadingQuery } from '../domain/reading-query.js';

/*
 * Ports of the telemetry module. Adapters live in ../infrastructure and are
 * bound in telemetry.module.ts. Writing and reading are separate ports: the
 * event consumer only writes, the API only reads.
 */

export interface ReadingWriter {
  /** Stores the reading unless the device already has one at that instant. False: duplicate. */
  saveIfAbsent(reading: Reading): Promise<boolean>;
}

export interface ReadingReader {
  /** Points of the query's window in ascending time, at most `limit` of them. */
  find(query: ReadingQuery, limit: number): Promise<ReadingPoint[]>;
}

/** Consumer-defined view of device access (implemented over DeviceFacade). */
export interface DeviceAccess {
  canView(actor: Principal, deviceId: string): Promise<boolean>;
}

export const READING_WRITER = Symbol('ReadingWriter');
export const READING_READER = Symbol('ReadingReader');
export const DEVICE_ACCESS = Symbol('DeviceAccess');
