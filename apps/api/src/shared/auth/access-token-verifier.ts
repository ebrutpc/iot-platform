import { jwtVerify } from 'jose';
import { UnauthenticatedError } from '../errors/domain-error.js';
import { isRole, type Principal } from './principal.js';

export const ACCESS_TOKEN_ISSUER = 'iot-platform/identity';
export const ACCESS_TOKEN_AUDIENCE = 'iot-platform';
export const ACCESS_TOKEN_ALGORITHM = 'HS256';

/** Claims inside an access token: `sub` = user id, `tid` = tenant id, `role`. */
export interface AccessTokenClaims {
  sub: string;
  tid: string | null;
  role: string;
}

/**
 * Verifies access tokens locally, without calling the identity module: any
 * module (or, later, any service) only needs the key. Uses HS256 with a shared
 * secret; when modules become services this moves to EdDSA + JWKS (ADR-0006).
 */
export class AccessTokenVerifier {
  private readonly key: Uint8Array;

  constructor(secret: string) {
    this.key = new TextEncoder().encode(secret);
  }

  async verify(token: string): Promise<Principal> {
    let payload: Partial<AccessTokenClaims>;
    try {
      ({ payload } = await jwtVerify<Partial<AccessTokenClaims>>(token, this.key, {
        algorithms: [ACCESS_TOKEN_ALGORITHM],
        issuer: ACCESS_TOKEN_ISSUER,
        audience: ACCESS_TOKEN_AUDIENCE,
        requiredClaims: ['sub', 'exp'],
      }));
    } catch {
      throw new UnauthenticatedError('Invalid or expired access token');
    }

    const { sub, tid, role } = payload;
    const tenantValid = role === 'SYSTEM_ADMIN' ? tid === null : typeof tid === 'string';
    if (typeof sub !== 'string' || !isRole(role) || !tenantValid) {
      throw new UnauthenticatedError('Invalid or expired access token');
    }
    return { userId: sub, tenantId: tid ?? null, role };
  }
}
