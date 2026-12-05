import { Injectable } from '@nestjs/common';
import { IdentityFacade } from '../../identity/index.js';
import type { IdentityLookup } from '../application/ports.js';

/**
 * IdentityLookup over the identity module's public facade (in-process).
 * When identity becomes its own service, only this adapter changes: it becomes
 * a client of identity's API, with a short cache.
 */
@Injectable()
export class IdentityLookupAdapter implements IdentityLookup {
  constructor(private readonly identity: IdentityFacade) {}

  tenantExists(tenantId: string): Promise<boolean> {
    return this.identity.tenantExists(tenantId);
  }

  usersInTenant(tenantId: string, userIds: string[]): Promise<string[]> {
    return this.identity.usersInTenant(tenantId, userIds);
  }
}
