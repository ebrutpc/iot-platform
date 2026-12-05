import { type Principal } from '../../../../shared/auth/principal.js';
import { ForbiddenError } from '../../../../shared/errors/domain-error.js';
import { type Page, type PageRequest, assertPageSize } from '../../../../shared/pagination/page.js';
import { UserAccessPolicy } from '../../domain/user-access.policy.js';
import { type User } from '../../domain/user.js';
import { type UserRepository } from '../ports.js';

export class ListUsers {
  constructor(private readonly users: UserRepository) {}

  async execute(actor: Principal, page: PageRequest): Promise<Page<User>> {
    const scope = UserAccessPolicy.listScope(actor);
    if (!scope) throw new ForbiddenError('You cannot list users');
    assertPageSize(page.first);
    return this.users.list(scope, page);
  }
}
