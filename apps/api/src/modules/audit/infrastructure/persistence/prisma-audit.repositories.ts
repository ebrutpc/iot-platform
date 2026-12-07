import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { LogEntry as LogRow } from '../../../../platform/database/generated/client.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import {
  decodeCursor,
  toPageBy,
  type CursorPosition,
  type Page,
  type PageRequest,
} from '../../../../shared/pagination/page.js';
import type { ActivityRepository, LogFilter, LogRepository } from '../../application/ports.js';
import type { ActivityScope, LogScope } from '../../domain/log-access.policy.js';
import { VIEWED_LOGS, type ActivityRecord, type LogEntry } from '../../domain/log-entry.js';
import type { HourlyViews } from '../../domain/log-view-analytics.js';

const position = (row: { occurredAt: Date; id: string }): CursorPosition => ({
  createdAt: row.occurredAt,
  id: row.id,
});

/** Newest-first keyset: rows strictly before the cursor in (occurredAt, id) order. */
function beforeCursor(after: string | null | undefined) {
  if (!after) return {};
  const { createdAt, id } = decodeCursor(after);
  return { OR: [{ occurredAt: { lt: createdAt } }, { occurredAt: createdAt, id: { lt: id } }] };
}

const newestFirst = [{ occurredAt: 'desc' as const }, { id: 'desc' as const }];

const toEntry = (row: LogRow): LogEntry => ({
  ...row,
  details: row.details as Record<string, string>,
});

@Injectable()
export class PrismaLogRepository implements LogRepository {
  constructor(private readonly prisma: PrismaService) {}

  async saveIfAbsent(entry: LogEntry): Promise<boolean> {
    const { count } = await this.prisma.logEntry.createMany({
      data: [{ ...entry, details: { ...entry.details } }],
      skipDuplicates: true,
    });
    return count === 1;
  }

  async list(scope: LogScope, filter: LogFilter): Promise<Page<LogEntry>> {
    const rows = await this.prisma.logEntry.findMany({
      where: {
        AND: [
          scope.tenantId !== undefined ? { tenantId: scope.tenantId } : {},
          scope.deviceIds !== undefined ? { deviceId: { in: [...scope.deviceIds] } } : {},
          filter.deviceId ? { deviceId: filter.deviceId } : {},
          beforeCursor(filter.after),
        ],
      },
      orderBy: newestFirst,
      take: filter.first + 1,
    });
    return toPageBy(rows.map(toEntry), filter.first, position);
  }
}

@Injectable()
export class PrismaActivityRepository implements ActivityRepository {
  constructor(private readonly prisma: PrismaService) {}

  async record(activity: Omit<ActivityRecord, 'id'>): Promise<void> {
    await this.prisma.userActivity.create({ data: { id: randomUUID(), ...activity } });
  }

  async list(scope: ActivityScope, page: PageRequest): Promise<Page<ActivityRecord>> {
    const rows = await this.prisma.userActivity.findMany({
      where: {
        AND: [
          scope.tenantId !== undefined ? { tenantId: scope.tenantId } : {},
          beforeCursor(page.after),
        ],
      },
      orderBy: newestFirst,
      take: page.first + 1,
    });
    const records = rows.map((r) => ({ ...r, action: VIEWED_LOGS }) satisfies ActivityRecord);
    return toPageBy(records, page.first, position);
  }

  /** Aggregated in PostgreSQL: one row per local day and hour, however many views. */
  hourlyViews(scope: ActivityScope, since: Date, timeZone: string): Promise<HourlyViews[]> {
    const tenantId = scope.tenantId ?? null;
    return this.prisma.$queryRaw<HourlyViews[]>`
      SELECT to_char(occurred_at AT TIME ZONE ${timeZone}, 'YYYY-MM-DD') AS day,
             extract(hour FROM occurred_at AT TIME ZONE ${timeZone})::int AS hour,
             count(*)::int AS views
      FROM audit.user_activity
      WHERE occurred_at >= ${since}
        AND (${tenantId}::uuid IS NULL OR tenant_id = ${tenantId}::uuid)
      GROUP BY 1, 2`;
  }
}
