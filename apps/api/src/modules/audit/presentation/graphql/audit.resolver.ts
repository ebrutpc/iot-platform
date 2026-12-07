import { Args, ID, Int, Query, Resolver } from '@nestjs/graphql';
import { CurrentPrincipal } from '../../../../platform/auth/auth.decorators.js';
import { PageArgs, toConnection } from '../../../../platform/graphql/pagination.js';
import type { Principal } from '../../../../shared/auth/principal.js';
import { GetLogViewAnalytics } from '../../application/use-cases/get-log-view-analytics.js';
import { ListLogViews } from '../../application/use-cases/list-log-views.js';
import { ViewLogs } from '../../application/use-cases/view-logs.js';
import {
  LogEntryConnection,
  LogEntryType,
  LogViewAnalyticsType,
  LogViewConnection,
  LogViewType,
} from './types.js';

const tenantArg = {
  type: () => ID,
  nullable: true,
  description: 'System admins only; others always get their own tenant.',
} as const;

/** Authorization is decided by LogAccessPolicy in the use cases. */
@Resolver()
export class AuditResolver {
  constructor(
    private readonly viewLogs: ViewLogs,
    private readonly listLogViews: ListLogViews,
    private readonly analytics: GetLogViewAnalytics,
  ) {}

  @Query(() => LogEntryConnection, {
    description: 'The operational log, newest first. Every call is recorded as "viewed_logs".',
  })
  async logs(
    @CurrentPrincipal() actor: Principal,
    @Args() page: PageArgs,
    @Args('deviceId', { type: () => ID, nullable: true }) deviceId?: string | null,
    @Args('tenantId', tenantArg) tenantId?: string | null,
  ): Promise<LogEntryConnection> {
    const result = await this.viewLogs.execute(actor, { ...page, deviceId, tenantId });
    return toConnection(result, (e) => LogEntryType.from(e));
  }

  @Query(() => LogViewConnection, { description: 'Who looked at the logs and when (admins).' })
  async logViews(
    @CurrentPrincipal() actor: Principal,
    @Args() page: PageArgs,
    @Args('tenantId', tenantArg) tenantId?: string | null,
  ): Promise<LogViewConnection> {
    const result = await this.listLogViews.execute(actor, { ...page, tenantId });
    return toConnection(result, (r) => LogViewType.from(r));
  }

  @Query(() => LogViewAnalyticsType, {
    description: 'When users look at the logs, and the busiest hours expected tomorrow (admins).',
  })
  async logViewAnalytics(
    @CurrentPrincipal() actor: Principal,
    @Args('days', {
      type: () => Int,
      defaultValue: 28,
      description: 'Complete days before today to include (1-90); today is always included.',
    })
    days: number,
    @Args('timeZone', { defaultValue: 'UTC', description: 'IANA time zone, e.g. Europe/Istanbul.' })
    timeZone: string,
    @Args('tenantId', tenantArg) tenantId?: string | null,
  ): Promise<LogViewAnalyticsType> {
    return LogViewAnalyticsType.from(
      await this.analytics.execute(actor, { days, timeZone, tenantId }),
    );
  }
}
