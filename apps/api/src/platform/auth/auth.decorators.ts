import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { Principal, Role } from '../../shared/auth/principal.js';
import { requestHolder } from './request-holder.js';

export const IS_PUBLIC = 'auth:isPublic';
export const REQUIRED_ROLES = 'auth:roles';

/** Opts an operation out of authentication (secure by default otherwise). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Restricts an operation to the given roles (coarse check; fine-grained rules live in policies). */
export const Roles = (...roles: Role[]) => SetMetadata(REQUIRED_ROLES, roles);

/** Injects the authenticated principal into a resolver argument. */
export const CurrentPrincipal = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Principal | undefined =>
    requestHolder(context).principal,
);
