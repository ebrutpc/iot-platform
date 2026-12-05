import type { ExecutionContext } from '@nestjs/common';
import { GqlExecutionContext, type GqlContextType } from '@nestjs/graphql';
import type { Principal } from '../../shared/auth/principal.js';

/** The object a request's principal is stored on, for HTTP and GraphQL alike. */
export interface RequestHolder {
  headers?: Record<string, string | string[] | undefined>;
  principal?: Principal;
}

export function requestHolder(context: ExecutionContext): RequestHolder {
  if (context.getType<GqlContextType>() === 'graphql') {
    const gqlContext = GqlExecutionContext.create(context).getContext<{ req?: RequestHolder }>();
    // graphql-ws operations have no HTTP request; the context itself holds the principal.
    return gqlContext.req ?? (gqlContext as RequestHolder);
  }
  return context.switchToHttp().getRequest<RequestHolder>();
}
