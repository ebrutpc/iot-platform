import { Email } from '../../domain/email.js';
import { assertAcceptablePassword } from '../../domain/password-policy.js';
import { User } from '../../domain/user.js';
import { type PasswordHasher, type UserRepository } from '../ports.js';

/** Creates the first SYSTEM_ADMIN from configuration if no user has that e-mail yet. */
export class EnsureSystemAdmin {
  constructor(
    private readonly users: UserRepository,
    private readonly hasher: PasswordHasher,
  ) {}

  async execute(rawEmail: string, password: string): Promise<void> {
    const email = Email.create(rawEmail);
    if (await this.users.findByEmail(email)) return;
    assertAcceptablePassword(password);
    const admin = User.register({
      tenantId: null,
      email,
      displayName: 'System Admin',
      role: 'SYSTEM_ADMIN',
      passwordHash: await this.hasher.hash(password),
    });
    await this.users.save(admin);
  }
}
