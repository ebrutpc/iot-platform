import { ValidationError } from '../../../shared/errors/domain-error.js';
import { Tenant } from './tenant.js';

describe('Tenant', () => {
  it('creates a tenant with a trimmed name', () => {
    const tenant = Tenant.create('  Acme Cold Chain ');

    expect(tenant.name).toBe('Acme Cold Chain');
    expect(tenant.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it.each(['', ' a ', 'x'.repeat(101)])('rejects name %j', (name) => {
    expect(() => Tenant.create(name)).toThrow(ValidationError);
  });
});
