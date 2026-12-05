import { ValidationError } from '../../../shared/errors/domain-error.js';

/** Trims a human-readable name and checks its length. */
export function boundedName(raw: string, field: string, min: number, max: number): string {
  const value = raw.trim();
  if (value.length < min || value.length > max) {
    throw new ValidationError(`${field} must be ${min}-${max} characters`);
  }
  return value;
}
