import type { Page, PageRequest } from '../../../shared/pagination/page.js';
import type { ActivityScope, LogScope } from '../domain/log-access.policy.js';
import type { ActivityRecord, LogEntry } from '../domain/log-entry.js';
import type { HourlyViews } from '../domain/log-view-analytics.js';

/*
 * Ports of the audit module. Adapters live in ../infrastructure and are bound
 * in audit.module.ts.
 */

export interface LogFilter extends PageRequest {
  deviceId?: string | null;
}

export interface LogRepository {
  /** Stores the entry unless one with its id exists (redelivered event). False: duplicate. */
  saveIfAbsent(entry: LogEntry): Promise<boolean>;
  /** Newest first. */
  list(scope: LogScope, filter: LogFilter): Promise<Page<LogEntry>>;
}

export interface ActivityRepository {
  record(activity: Omit<ActivityRecord, 'id'>): Promise<void>;
  /** Newest first. */
  list(scope: ActivityScope, page: PageRequest): Promise<Page<ActivityRecord>>;
  /** Views since `since`, counted per local day and hour in `timeZone`. */
  hourlyViews(scope: ActivityScope, since: Date, timeZone: string): Promise<HourlyViews[]>;
}

/** Consumer-defined view of device access (implemented over DeviceFacade). */
export interface DeviceAccess {
  permittedDeviceIds(userId: string): Promise<string[]>;
}

export interface Clock {
  now(): Date;
}

export const LOG_REPOSITORY = Symbol('LogRepository');
export const ACTIVITY_REPOSITORY = Symbol('ActivityRepository');
export const AUDIT_DEVICE_ACCESS = Symbol('AuditDeviceAccess');
export const AUDIT_CLOCK = Symbol('AuditClock');
