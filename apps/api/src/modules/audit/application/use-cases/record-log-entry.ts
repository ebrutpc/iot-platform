import type { LogEntry } from '../../domain/log-entry.js';
import type { LogRepository } from '../ports.js';

/** Stores a log entry built from an event; idempotent by the event id. */
export class RecordLogEntry {
  constructor(private readonly logs: LogRepository) {}

  /** False when the entry was already stored (redelivered event). */
  execute(entry: LogEntry): Promise<boolean> {
    return this.logs.saveIfAbsent(entry);
  }
}
