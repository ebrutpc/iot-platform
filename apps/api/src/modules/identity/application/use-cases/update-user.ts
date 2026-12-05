import { type Principal } from '../../../../shared/auth/principal.js';
import { type User } from '../../domain/user.js';
import { type UserRepository } from '../ports.js';
import { loadManageableUser } from '../support/user-access.js';

export class UpdateUser {
  constructor(private readonly users: UserRepository) {}

  async execute(actor: Principal, id: string, changes: { displayName?: string }): Promise<User> {
    const user = await loadManageableUser(this.users, actor, id);
    if (changes.displayName !== undefined) user.rename(changes.displayName);
    await this.users.save(user);
    return user;
  }
}
