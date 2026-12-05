import { ValidationError } from '../../../shared/errors/domain-error.js';
import { Email } from './email.js';
import { User } from './user.js';

const base = {
  email: Email.create('ada@example.com'),
  displayName: 'Ada',
  passwordHash: 'hash',
};

describe('User', () => {
  it('registers a tenant user with an id and creation time', () => {
    const user = User.register({ ...base, tenantId: 't-1', role: 'USER' });

    expect(user.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(user.tenantId).toBe('t-1');
    expect(user.createdAt).toBeInstanceOf(Date);
  });

  it('requires a tenant for company roles', () => {
    expect(() => User.register({ ...base, tenantId: null, role: 'COMPANY_ADMIN' })).toThrow(
      ValidationError,
    );
  });

  it('keeps system admins outside every tenant', () => {
    expect(() => User.register({ ...base, tenantId: 't-1', role: 'SYSTEM_ADMIN' })).toThrow(
      ValidationError,
    );
    expect(User.register({ ...base, tenantId: null, role: 'SYSTEM_ADMIN' }).tenantId).toBeNull();
  });

  it.each(['', '   ', 'x'.repeat(101)])('rejects display name %j', (displayName) => {
    expect(() => User.register({ ...base, displayName, tenantId: 't-1', role: 'USER' })).toThrow(
      ValidationError,
    );
  });

  it('changes role within the tenant', () => {
    const user = User.register({ ...base, tenantId: 't-1', role: 'USER' });

    user.changeRole('COMPANY_ADMIN');

    expect(user.role).toBe('COMPANY_ADMIN');
  });

  it('cannot turn a tenant user into a system admin (or back)', () => {
    const user = User.register({ ...base, tenantId: 't-1', role: 'USER' });
    const admin = User.register({ ...base, tenantId: null, role: 'SYSTEM_ADMIN' });

    expect(() => user.changeRole('SYSTEM_ADMIN')).toThrow(ValidationError);
    expect(() => admin.changeRole('USER')).toThrow(ValidationError);
  });

  it('renames with the same rules as registration', () => {
    const user = User.register({ ...base, tenantId: 't-1', role: 'USER' });

    user.rename('  Ada Lovelace ');

    expect(user.displayName).toBe('Ada Lovelace');
    expect(() => user.rename('')).toThrow(ValidationError);
  });
});
