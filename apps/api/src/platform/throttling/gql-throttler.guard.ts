import { type ExecutionContext, Injectable } from '@nestjs/common';
import { GqlExecutionContext, type GqlContextType } from '@nestjs/graphql';
import { ThrottlerGuard, type ThrottlerLimitDetail } from '@nestjs/throttler';
import { GraphQLError } from 'graphql';

export const TOO_MANY_REQUESTS = 'TOO_MANY_REQUESTS';

/**
 * Rate limiting for both REST (health) and GraphQL operations.
 *
 * GraphQL requests all hit the same POST /graphql route, so the guard reads
 * the underlying HTTP request/response from the GraphQL context. Operations
 * sent over the graphql-ws WebSocket have no HTTP response to put rate-limit
 * headers on; they are not throttled per message (the connection itself is
 * established through an authenticated upgrade request).
 */
@Injectable()
export class GqlThrottlerGuard extends ThrottlerGuard {
  protected override async shouldSkip(context: ExecutionContext): Promise<boolean> {
    if (this.isGraphql(context) && !this.gqlContext(context).res) return true;
    return super.shouldSkip(context);
  }

  protected override getRequestResponse(context: ExecutionContext) {
    if (!this.isGraphql(context)) return super.getRequestResponse(context);
    const { req, res } = this.gqlContext(context);
    return { req: req as Record<string, unknown>, res: res as Record<string, unknown> };
  }

  protected override async throwThrottlingException(
    context: ExecutionContext,
    detail: ThrottlerLimitDetail,
  ): Promise<void> {
    if (!this.isGraphql(context)) return super.throwThrottlingException(context, detail);
    throw new GraphQLError('Too many requests, please retry later.', {
      extensions: {
        code: TOO_MANY_REQUESTS,
        retryAfterSeconds: Math.ceil(detail.timeToBlockExpire),
      },
    });
  }

  private isGraphql(context: ExecutionContext): boolean {
    return context.getType<GqlContextType>() === 'graphql';
  }

  private gqlContext(context: ExecutionContext): { req?: unknown; res?: unknown } {
    return GqlExecutionContext.create(context).getContext();
  }
}
