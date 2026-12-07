import { randomUUID } from 'node:crypto';
import {
  decodeCursor,
  toPageBy,
  type CursorPosition,
  type Page,
  type PageRequest,
} from '../../../../shared/pagination/page.js';
import type { ActivityScope, LogScope } from '../../domain/log-access.policy.js';
import type { ActivityRecord, LogEntry } from '../../domain/log-entry.js';
import type { HourlyViews } from '../../domain/log-view-analytics.js';
import type {
  ActivityRepository,
  Clock,
  DeviceAccess,
  LogFilter,
  LogRepository,
} from '../ports.js';

const position = (row: { occurredAt: Date; id: string }): CursorPosition => ({
  createdAt: row.occurredAt,
  id: row.id,
});

/** Newest first; the cursor is the last row of the previous page. */
function newestFirst<T extends { occurredAt: Date; id: string }>(
  rows: T[],
  page: PageRequest,
): Page<T> {
  const sorted = [...rows].sort(
    (a, b) => b.occurredAt.getTime() - a.occurredAt.getTime() || (a.id < b.id ? 1 : -1),
  );
  const cursor = page.after ? decodeCursor(page.after) : null;
  const after = cursor
    ? sorted.filter(
        (r) =>
          r.occurredAt.getTime() < cursor.createdAt.getTime() ||
          (r.occurredAt.getTime() === cursor.createdAt.getTime() && r.id < cursor.id),
      )
    : sorted;
  return toPageBy(after.slice(0, page.first + 1), page.first, position);
}

/** Same semantics as the PostgreSQL repository (checked by the shared contract tests). */
export class InMemoryLogRepository implements LogRepository {
  readonly entries: LogEntry[] = [];

  saveIfAbsent(entry: LogEntry): Promise<boolean> {
    if (this.entries.some((e) => e.id === entry.id)) return Promise.resolve(false);
    this.entries.push(entry);
    return Promise.resolve(true);
  }

  list(scope: LogScope, filter: LogFilter): Promise<Page<LogEntry>> {
    const visible = this.entries.filter(
      (e) =>
        (scope.tenantId === undefined || e.tenantId === scope.tenantId) &&
        (scope.deviceIds === undefined ||
          (e.deviceId !== null && scope.deviceIds.includes(e.deviceId))) &&
        (!filter.deviceId || e.deviceId === filter.deviceId),
    );
    return Promise.resolve(newestFirst(visible, filter));
  }
}

export class InMemoryActivityRepository implements ActivityRepository {
  readonly records: ActivityRecord[] = [];

  record(activity: Omit<ActivityRecord, 'id'>): Promise<void> {
    this.records.push({ id: randomUUID(), ...activity });
    return Promise.resolve();
  }

  list(scope: ActivityScope, page: PageRequest): Promise<Page<ActivityRecord>> {
    return Promise.resolve(newestFirst(this.inScope(scope), page));
  }

  hourlyViews(scope: ActivityScope, since: Date, timeZone: string): Promise<HourlyViews[]> {
    const format = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    });
    const counts = new Map<string, HourlyViews>();
    for (const r of this.inScope(scope).filter((r) => r.occurredAt >= since)) {
      const parts = Object.fromEntries(
        format.formatToParts(r.occurredAt).map((p) => [p.type, p.value]),
      );
      const day = `${parts.year}-${parts.month}-${parts.day}`;
      const hour = Number(parts.hour);
      const key = `${day} ${hour}`;
      const bucket = counts.get(key) ?? { day, hour, views: 0 };
      bucket.views++;
      counts.set(key, bucket);
    }
    return Promise.resolve([...counts.values()]);
  }

  private inScope(scope: ActivityScope): ActivityRecord[] {
    return this.records.filter(
      (r) => scope.tenantId === undefined || r.tenantId === scope.tenantId,
    );
  }
}

export class FixedDeviceAccess implements DeviceAccess {
  constructor(private readonly permitted: Readonly<Record<string, string[]>> = {}) {}

  permittedDeviceIds(userId: string): Promise<string[]> {
    return Promise.resolve(this.permitted[userId] ?? []);
  }
}

export class FixedClock implements Clock {
  constructor(public current: Date) {}

  now(): Date {
    return this.current;
  }
}
