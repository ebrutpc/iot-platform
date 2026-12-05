import { ValidationError } from '../../../shared/errors/domain-error.js';
import { Email } from './email.js';

describe('Email', () => {
  it('normalises case and surrounding whitespace', () => {
    expect(Email.create('  Ada.Lovelace@Example.COM ').value).toBe('ada.lovelace@example.com');
  });

  it('treats differently written forms of the same address as equal', () => {
    expect(Email.create('A@B.io').equals(Email.create('a@b.io'))).toBe(true);
  });

  it.each([
    '',
    'plain',
    'no-domain@',
    '@no-local.io',
    'two@@at.io',
    'space in@x.io',
    `${'a'.repeat(250)}@x.io`,
  ])('rejects %j', (raw) => {
    expect(() => Email.create(raw)).toThrow(ValidationError);
  });
});
