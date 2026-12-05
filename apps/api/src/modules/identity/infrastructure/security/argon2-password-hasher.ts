import { Injectable } from '@nestjs/common';
import argon2 from 'argon2';
import type { PasswordHasher } from '../../application/ports.js';

/**
 * argon2id with the library defaults (64 MiB, 3 passes, 4 lanes), which are
 * above the OWASP minimum. The salt and parameters travel inside the hash, so
 * they can be raised later without invalidating stored passwords.
 */
@Injectable()
export class Argon2PasswordHasher implements PasswordHasher {
  hash(password: string): Promise<string> {
    return argon2.hash(password, { type: argon2.argon2id });
  }

  async verify(hash: string, password: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, password);
    } catch {
      return false; // malformed hash
    }
  }
}
