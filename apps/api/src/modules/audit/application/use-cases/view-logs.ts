import type { Principal } from '../../../../shared/auth/principal.js';
import { assertPageSize, type Page, type PageRequest } from '../../../../shared/pagination/page.js';
import { LogAccessPolicy } from '../../domain/log-access.policy.js';
import { VIEWED_LOGS, type LogEntry } from '../../domain/log-entry.js';
import type { ActivityRepository, Clock, DeviceAccess, LogRepository } from '../ports.js';

export interface ViewLogsInput extends PageRequest {
  /** System admins only; others always see their own tenant. */
  tenantId?: string | null;
  deviceId?: string | null;
}

/**
 * Reads the log entries the caller may see and records that they did
 * ({ user_id, timestamp, action: "viewed_logs" }). Only views that were
 * actually served are recorded.
 */
export class ViewLogs {
  constructor(
    private readonly logs: LogRepository,
    private readonly activity: ActivityRepository,
    private readonly devices: DeviceAccess,
    private readonly clock: Clock,
  ) {}

  async execute(actor: Principal, input: ViewLogsInput): Promise<Page<LogEntry>> {
    assertPageSize(input.first);
    const permitted =
      actor.role === 'USER' ? await this.devices.permittedDeviceIds(actor.userId) : [];
    const scope = LogAccessPolicy.logScope(actor, input.tenantId ?? null, permitted);

    const page = await this.logs.list(scope, input);
    await this.activity.record({
      userId: actor.userId,
      tenantId: actor.tenantId,
      action: VIEWED_LOGS,
      occurredAt: this.clock.now(),
    });
    return page;
  }
}
