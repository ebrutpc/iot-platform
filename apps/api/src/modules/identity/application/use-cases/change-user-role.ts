import { type Principal, type Role } from '../../../../shared/auth/principal.js';
import { ForbiddenError } from '../../../../shared/errors/domain-error.js';
import { UserAccessPolicy } from '../../domain/user-access.policy.js';
import { type User } from '../../domain/user.js';
import { type UserRepository } from '../ports.js';
import { loadManageableUser } from '../support/user-access.js';

export class ChangeUserRole {
  constructor(private readonly users: UserRepository) {}

  async execute(actor: Principal, id: string, role: Role): Promise<User> {
    if (id === actor.userId) throw new ForbiddenError('You cannot change your own role');
    const user = await loadManageableUser(this.users, actor, id);
    if (!UserAccessPolicy.canAssignRole(actor, role, user.tenantId)) {
      throw new ForbiddenError('You cannot assign this role');
    }
    user.changeRole(role);
    await this.users.save(user);
    return user;
  }
}
