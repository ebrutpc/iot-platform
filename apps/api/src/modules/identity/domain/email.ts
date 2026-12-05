import { ValidationError } from '../../../shared/errors/domain-error.js';

const MAX_LENGTH = 254;
// Deliberately simple: one @, no whitespace, a dot in the domain. Ownership is
// proven by other means; this only catches obvious typos.
const PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Value object: a normalised e-mail address, used as the login name. */
export class Email {
  private constructor(readonly value: string) {}

  static create(raw: string): Email {
    const value = raw.trim().toLowerCase();
    if (value.length > MAX_LENGTH || !PATTERN.test(value)) {
      throw new ValidationError('Invalid e-mail address');
    }
    return new Email(value);
  }

  equals(other: Email): boolean {
    return this.value === other.value;
  }

  toString(): string {
    return this.value;
  }
}
