import { UnauthenticatedError } from '../../../../shared/errors/domain-error.js';
import { Email } from '../../domain/email.js';
import { type User } from '../../domain/user.js';
import { type PasswordHasher, type UserRepository } from '../ports.js';
import { type AuthSession, type SessionTokens } from '../support/session-tokens.js';

export class Login {
  private dummyHash?: Promise<string>;

  constructor(
    private readonly users: UserRepository,
    private readonly hasher: PasswordHasher,
    private readonly sessions: SessionTokens,
  ) {}

  async execute(input: { email: string; password: string }): Promise<AuthSession> {
    const user = await this.findUser(input.email);
    // Verify against a dummy hash for unknown users too, so response time does
    // not reveal which e-mail addresses have an account.
    this.dummyHash ??= this.hasher.hash('dummy-password-for-timing');
    const hash = user?.passwordHash ?? (await this.dummyHash);
    const valid = await this.hasher.verify(hash, input.password);

    if (!user || !valid) throw new UnauthenticatedError('Invalid e-mail or password');
    return this.sessions.start(user);
  }

  private async findUser(rawEmail: string): Promise<User | null> {
    try {
      return await this.users.findByEmail(Email.create(rawEmail));
    } catch {
      return null; // malformed e-mail: same answer as an unknown one
    }
  }
}
