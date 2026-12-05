import { Controller, Get } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';

/**
 * Container liveness probe. The only REST endpoint: probes and load balancers
 * speak plain HTTP, everything else goes through GraphQL. Dependency checks
 * (database, broker) are added as the modules that own them arrive.
 */
@SkipThrottle()
@Controller('health')
export class HealthController {
  @Get()
  check(): { status: 'ok' } {
    return { status: 'ok' };
  }
}
