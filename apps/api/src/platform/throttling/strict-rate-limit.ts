import { SetMetadata, type ExecutionContext } from '@nestjs/common';

const STRICT_RATE_LIMIT = 'throttle:strict';

/**
 * Puts an operation under the extra "strict" throttler (in addition to the
 * default one). Used for operations worth guessing, such as login.
 */
export const StrictRateLimit = () => SetMetadata(STRICT_RATE_LIMIT, true);

export function isStrictRateLimited(context: ExecutionContext): boolean {
  return Reflect.getMetadata(STRICT_RATE_LIMIT, context.getHandler()) === true;
}
