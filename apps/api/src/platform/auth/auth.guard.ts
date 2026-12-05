import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  Optional,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AccessTokenVerifier } from '../../shared/auth/access-token-verifier.js';
import {
  API_KEY_AUTHENTICATOR,
  type ApiKeyAuthenticator,
} from '../../shared/auth/api-key-authenticator.js';
import type { Principal, Role } from '../../shared/auth/principal.js';
import { ForbiddenError, UnauthenticatedError } from '../../shared/errors/domain-error.js';
import { IS_PUBLIC, REQUIRED_ROLES } from './auth.decorators.js';
import { requestHolder, type RequestHolder } from './request-holder.js';

/**
 * Global guard: every operation needs a principal unless marked @Public().
 * Credentials: `Authorization: Bearer <access token>` (verified locally) or
 * `x-api-key: <key>` (resolved by the identity module through a port).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: AccessTokenVerifier,
    @Optional() @Inject(API_KEY_AUTHENTICATOR) private readonly apiKeys?: ApiKeyAuthenticator,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const holder = requestHolder(context);
    holder.principal ??= await this.authenticate(holder);

    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(REQUIRED_ROLES, targets);
    if (roles?.length && !roles.includes(holder.principal.role)) {
      throw new ForbiddenError('You do not have permission to perform this action');
    }
    return true;
  }

  private async authenticate({ headers = {} }: RequestHolder): Promise<Principal> {
    const authorization = header(headers.authorization);
    if (authorization?.startsWith('Bearer ')) {
      return this.tokens.verify(authorization.slice('Bearer '.length).trim());
    }

    const apiKey = header(headers['x-api-key']);
    if (apiKey && this.apiKeys) {
      const principal = await this.apiKeys.authenticate(apiKey);
      if (principal) return principal;
      throw new UnauthenticatedError('Invalid API key');
    }

    throw new UnauthenticatedError('Authentication required');
  }
}

function header(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
