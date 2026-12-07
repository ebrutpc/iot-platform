import type { Principal } from '../../../../shared/auth/principal.js';
import { assertPageSize, type Page, type PageRequest } from '../../../../shared/pagination/page.js';
import type { ActivityRecord } from '../../domain/log-entry.js';
import type { ActivityRepository } from '../ports.js';
import { requireActivityScope } from '../support/require-activity-scope.js';

/** Who looked at the logs and when, newest first (admins only). */
export class ListLogViews {
  constructor(private readonly activity: ActivityRepository) {}

  async execute(
    actor: Principal,
    input: PageRequest & { tenantId?: string | null },
  ): Promise<Page<ActivityRecord>> {
    assertPageSize(input.first);
    return await this.activity.list(requireActivityScope(actor, input.tenantId ?? null), input);
  }
}
