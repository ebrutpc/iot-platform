import { type Principal } from '../../../../shared/auth/principal.js';
import { ForbiddenError } from '../../../../shared/errors/domain-error.js';

/** Tenants are managed by system admins only; a company sees just its own tenant id. */
export function assertSystemAdmin(actor: Principal): void {
  if (actor.role !== 'SYSTEM_ADMIN') {
    throw new ForbiddenError('Only system admins can manage tenants');
  }
}
