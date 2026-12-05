import { randomUUID } from 'node:crypto';
import type { Role } from '../../../shared/auth/principal.js';
import { ValidationError } from '../../../shared/errors/domain-error.js';
import type { Email } from './email.js';
import { boundedName } from './text.js';

export interface UserProps {
  id: string;
  tenantId: string | null;
  email: Email;
  displayName: string;
  role: Role;
  passwordHash: string;
  createdAt: Date;
}

/**
 * Aggregate root of identity. Invariant: a SYSTEM_ADMIN belongs to no tenant,
 * every other user belongs to exactly one. Who may do what to a user is not
 * decided here but in UserAccessPolicy.
 */
export class User {
  private constructor(private readonly props: UserProps) {}

  static register(input: Omit<UserProps, 'id' | 'createdAt'>): User {
    assertTenantMatchesRole(input.tenantId, input.role);
    return new User({
      ...input,
      id: randomUUID(),
      displayName: boundedName(input.displayName, 'Display name', 1, 100),
      createdAt: new Date(),
    });
  }

  static restore(props: UserProps): User {
    return new User({ ...props });
  }

  changeRole(role: Role): void {
    assertTenantMatchesRole(this.props.tenantId, role);
    this.props.role = role;
  }

  rename(displayName: string): void {
    this.props.displayName = boundedName(displayName, 'Display name', 1, 100);
  }

  get id() {
    return this.props.id;
  }
  get tenantId() {
    return this.props.tenantId;
  }
  get email() {
    return this.props.email;
  }
  get displayName() {
    return this.props.displayName;
  }
  get role() {
    return this.props.role;
  }
  get passwordHash() {
    return this.props.passwordHash;
  }
  get createdAt() {
    return this.props.createdAt;
  }
}

function assertTenantMatchesRole(tenantId: string | null, role: Role): void {
  if (role === 'SYSTEM_ADMIN' && tenantId !== null) {
    throw new ValidationError('A system admin cannot belong to a tenant');
  }
  if (role !== 'SYSTEM_ADMIN' && tenantId === null) {
    throw new ValidationError('A company user must belong to a tenant');
  }
}
