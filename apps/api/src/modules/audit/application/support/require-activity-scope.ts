import type { Principal } from '../../../../shared/auth/principal.js';
import { ForbiddenError } from '../../../../shared/errors/domain-error.js';
import { LogAccessPolicy, type ActivityScope } from '../../domain/log-access.policy.js';

/** The activity the caller may review; users may not review any. */
export function requireActivityScope(actor: Principal, tenantId: string | null): ActivityScope {
  const scope = LogAccessPolicy.activityScope(actor, tenantId);
  if (!scope) throw new ForbiddenError('Only admins can review user activity');
  return scope;
}
