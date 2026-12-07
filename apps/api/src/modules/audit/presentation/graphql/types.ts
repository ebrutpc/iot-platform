import { Field, Float, ID, Int, ObjectType, registerEnumType } from '@nestjs/graphql';
import { Paginated } from '../../../../platform/graphql/pagination.js';
import type { LogViewAnalytics } from '../../application/use-cases/get-log-view-analytics.js';
import type { ActivityRecord, LogEntry, LogKind, LogLevel } from '../../domain/log-entry.js';

export const LogLevelEnum = { INFO: 'INFO', WARN: 'WARN' } as const;
registerEnumType(LogLevelEnum, { name: 'LogLevel' });

export const LogKindEnum = {
  DEVICE_ONLINE: 'DEVICE_ONLINE',
  DEVICE_OFFLINE: 'DEVICE_OFFLINE',
  TELEMETRY_REJECTED: 'TELEMETRY_REJECTED',
} as const;
registerEnumType(LogKindEnum, { name: 'LogKind' });

@ObjectType('LogEntry')
export class LogEntryType {
  @Field(() => ID) id: string;
  @Field() occurredAt: Date;
  @Field(() => LogLevelEnum) level: LogLevel;
  @Field(() => LogKindEnum) kind: LogKind;
  @Field() message: string;
  @Field(() => ID, { nullable: true }) deviceId: string | null;
  @Field(() => ID, { nullable: true, description: 'Null when no tenant could be determined.' })
  tenantId: string | null;

  static from(e: LogEntry): LogEntryType {
    return {
      id: e.id,
      occurredAt: e.occurredAt,
      level: e.level,
      kind: e.kind,
      message: e.message,
      deviceId: e.deviceId,
      tenantId: e.tenantId,
    };
  }
}

@ObjectType()
export class LogEntryConnection extends Paginated(LogEntryType) {}

@ObjectType('LogView', { description: 'A user looked at the logs.' })
export class LogViewType {
  @Field(() => ID) userId: string;
  @Field() action: string;
  @Field() timestamp: Date;

  static from(r: ActivityRecord): LogViewType {
    return { userId: r.userId, action: r.action, timestamp: r.occurredAt };
  }
}

@ObjectType()
export class LogViewConnection extends Paginated(LogViewType) {}

@ObjectType('LogViewAnalytics', { description: 'When users look at the logs.' })
export class LogViewAnalyticsType {
  @Field() timeZone: string;
  @Field({ description: 'First analysed day (YYYY-MM-DD, in timeZone).' }) from: string;
  @Field({ description: 'Last analysed day: today (not used for the forecast).' }) to: string;
  @Field(() => Int) totalViews: number;
  @Field(() => [Int], { description: 'Views per hour of the day (index = hour).' })
  hourly: number[];
  @Field(() => [[Int]], { description: 'Views per weekday (index 0 = Monday) and hour.' })
  heatmap: number[][];
  @Field(() => [Float], { description: 'Expected views per hour tomorrow.' })
  forecast: number[];
  @Field(() => [Int], { description: 'Busiest expected hours tomorrow, busiest first.' })
  peakHours: number[];

  static from(a: LogViewAnalytics): LogViewAnalyticsType {
    return { ...a, forecast: a.forecast.map((v) => Math.round(v * 100) / 100) };
  }
}
