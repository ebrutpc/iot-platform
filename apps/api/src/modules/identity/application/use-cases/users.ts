import { Inject, Injectable } from '@nestjs/common';
import type { Principal, Role } from '../../../../shared/auth/principal.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../../../shared/errors/domain-error.js';
import { assertPageSize, type Page, type PageRequest } from '../../../../shared/pagination/page.js';
import { Email } from '../../domain/email.js';
import { assertAcceptablePassword } from '../../domain/password-policy.js';
import { UserAccessPolicy } from '../../domain/user-access.policy.js';
import { User } from '../../domain/user.js';
import {
  PASSWORD_HASHER,
  TENANT_REPOSITORY,
  USER_REPOSITORY,
  type PasswordHasher,
  type TenantRepository,
  type UserRepository,
} from '../ports.js';

export interface CreateUserInput {
  /** Defaults to the caller's tenant; ignored for SYSTEM_ADMIN. */
  tenantId?: string | null;
  email: string;
  displayName: string;
  role: Role;
  password: string;
}

const userNotFound = () => new NotFoundError('User not found');

/**
 * Loads a user the actor may see. Users the actor may not see are reported as
 * missing, so other tenants' user ids cannot be probed.
 */
async function loadVisibleUser(users: UserRepository, actor: Principal, id: string): Promise<User> {
  const user = await users.findById(id);
  if (!user || !UserAccessPolicy.canView(actor, user)) throw userNotFound();
  return user;
}

async function loadManageableUser(users: UserRepository, actor: Principal, id: string) {
  const user = await loadVisibleUser(users, actor, id);
  if (!UserAccessPolicy.canManage(actor, user)) {
    throw new ForbiddenError('You cannot manage this user');
  }
  return user;
}

@Injectable()
export class CreateUser {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(TENANT_REPOSITORY) private readonly tenants: TenantRepository,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
  ) {}

  async execute(actor: Principal, input: CreateUserInput): Promise<User> {
    const tenantId = input.role === 'SYSTEM_ADMIN' ? null : (input.tenantId ?? actor.tenantId);
    if (!UserAccessPolicy.canAssignRole(actor, input.role, tenantId)) {
      throw new ForbiddenError('You cannot create this kind of user here');
    }
    if (tenantId !== null && !(await this.tenants.findById(tenantId))) {
      throw new NotFoundError('Tenant not found');
    }
    assertAcceptablePassword(input.password);
    const email = Email.create(input.email);
    if (await this.users.findByEmail(email)) {
      throw new ConflictError('A user with this e-mail already exists');
    }

    const user = User.register({
      tenantId,
      email,
      displayName: input.displayName,
      role: input.role,
      passwordHash: await this.hasher.hash(input.password),
    });
    await this.users.save(user); // also raises ConflictError if a concurrent request won
    return user;
  }
}

@Injectable()
export class ListUsers {
  constructor(@Inject(USER_REPOSITORY) private readonly users: UserRepository) {}

  async execute(actor: Principal, page: PageRequest): Promise<Page<User>> {
    const scope = UserAccessPolicy.listScope(actor);
    if (!scope) throw new ForbiddenError('You cannot list users');
    assertPageSize(page.first);
    return this.users.list(scope, page);
  }
}

@Injectable()
export class GetUser {
  constructor(@Inject(USER_REPOSITORY) private readonly users: UserRepository) {}

  execute(actor: Principal, id: string): Promise<User> {
    return loadVisibleUser(this.users, actor, id);
  }
}

@Injectable()
export class UpdateUser {
  constructor(@Inject(USER_REPOSITORY) private readonly users: UserRepository) {}

  async execute(actor: Principal, id: string, changes: { displayName?: string }): Promise<User> {
    const user = await loadManageableUser(this.users, actor, id);
    if (changes.displayName !== undefined) user.rename(changes.displayName);
    await this.users.save(user);
    return user;
  }
}

@Injectable()
export class ChangeUserRole {
  constructor(@Inject(USER_REPOSITORY) private readonly users: UserRepository) {}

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
