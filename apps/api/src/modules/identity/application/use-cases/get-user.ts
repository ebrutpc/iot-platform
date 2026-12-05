import { type Principal } from '../../../../shared/auth/principal.js';
import { type User } from '../../domain/user.js';
import { type UserRepository } from '../ports.js';
import { loadVisibleUser } from '../support/user-access.js';

export class GetUser {
  constructor(private readonly users: UserRepository) {}

  execute(actor: Principal, id: string): Promise<User> {
    return loadVisibleUser(this.users, actor, id);
  }
}
