export type LogLevel = 'INFO' | 'WARN';
export type LogKind = 'DEVICE_ONLINE' | 'DEVICE_OFFLINE' | 'TELEMETRY_REJECTED';

/**
 * One entry of the operational log, built from an event other modules
 * published. Its id is the event id, so a redelivered event is stored once.
 */
export interface LogEntry {
  id: string;
  /** Null when the source could not be tied to a tenant (e.g. an unknown sensor). */
  tenantId: string | null;
  deviceId: string | null;
  occurredAt: Date;
  level: LogLevel;
  kind: LogKind;
  message: string;
  /** Structured context for analysis (kept as JSON). */
  details: Readonly<Record<string, string>>;
}

export const VIEWED_LOGS = 'viewed_logs';

/** A user looked at the logs (the case's record: user_id, timestamp, action). */
export interface ActivityRecord {
  id: string;
  userId: string;
  tenantId: string | null;
  action: typeof VIEWED_LOGS;
  occurredAt: Date;
}
