import type { Principal } from './principal.js';

/**
 * Resolves an API key (machine clients, `x-api-key` header) to the principal it
 * acts as. Implemented by the identity module; the transport layer only knows
 * this port. Returns null for unknown or revoked keys.
 */
export interface ApiKeyAuthenticator {
  authenticate(apiKey: string): Promise<Principal | null>;
}

export const API_KEY_AUTHENTICATOR = Symbol('API_KEY_AUTHENTICATOR');
