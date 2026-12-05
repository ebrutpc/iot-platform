import { type Principal } from '../../../../shared/auth/principal.js';
import { ForbiddenError, NotFoundError } from '../../../../shared/errors/domain-error.js';
import { UserAccessPolicy } from '../../domain/user-access.policy.js';
import { type User } from '../../domain/user.js';
import { type UserRepository } from '../ports.js';

export const userNotFound = () => new NotFoundError('User not found');

/**
 * Loads a user the actor may see. Users the actor may not see are reported as
 * missing, so other tenants' user ids cannot be probed.
 */
export async function loadVisibleUser(
  users: UserRepository,
  actor: Principal,
  id: string,
): Promise<User> {
  const user = await users.findById(id);
  if (!user || !UserAccessPolicy.canView(actor, user)) throw userNotFound();
  return user;
}

export async function loadManageableUser(users: UserRepository, actor: Principal, id: string) {
  const user = await loadVisibleUser(users, actor, id);
  if (!UserAccessPolicy.canManage(actor, user)) {
    throw new ForbiddenError('You cannot manage this user');
  }
  return user;
}
