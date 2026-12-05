import { type Principal, type Role } from '../../../../shared/auth/principal.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../../../shared/errors/domain-error.js';
import { Email } from '../../domain/email.js';
import { assertAcceptablePassword } from '../../domain/password-policy.js';
import { UserAccessPolicy } from '../../domain/user-access.policy.js';
import { User } from '../../domain/user.js';
import { type PasswordHasher, type TenantRepository, type UserRepository } from '../ports.js';

export interface CreateUserInput {
  /** Defaults to the caller's tenant; ignored for SYSTEM_ADMIN. */
  tenantId?: string | null;
  email: string;
  displayName: string;
  role: Role;
  password: string;
}

export class CreateUser {
  constructor(
    private readonly users: UserRepository,
    private readonly tenants: TenantRepository,
    private readonly hasher: PasswordHasher,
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
