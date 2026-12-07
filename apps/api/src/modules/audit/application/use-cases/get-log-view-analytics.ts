import type { Principal } from '../../../../shared/auth/principal.js';
import {
  AnalyticsWindow,
  analyzeLogViews,
  type LogViewReport,
} from '../../domain/log-view-analytics.js';
import type { ActivityRepository, Clock } from '../ports.js';
import { requireActivityScope } from '../support/require-activity-scope.js';

export interface LogViewAnalyticsInput {
  /** Complete days before today to analyse, besides today (default 28). */
  days?: number;
  /** IANA time zone the hours are counted in (default UTC). */
  timeZone?: string;
  /** System admins only. */
  tenantId?: string | null;
}

export interface LogViewAnalytics extends LogViewReport {
  timeZone: string;
  /** First analysed local day and today (YYYY-MM-DD). */
  from: string;
  to: string;
}

/** When do users look at the logs, and when will they tomorrow (admins only). */
export class GetLogViewAnalytics {
  constructor(
    private readonly activity: ActivityRepository,
    private readonly clock: Clock,
  ) {}

  async execute(actor: Principal, input: LogViewAnalyticsInput): Promise<LogViewAnalytics> {
    const scope = requireActivityScope(actor, input.tenantId ?? null);
    const window = AnalyticsWindow.create({
      days: input.days ?? 28,
      timeZone: input.timeZone ?? 'UTC',
      now: this.clock.now(),
    });
    const views = await this.activity.hourlyViews(scope, window.since, window.timeZone);
    return {
      ...analyzeLogViews(views, window),
      timeZone: window.timeZone,
      from: window.days[0]!,
      to: window.today,
    };
  }
}
