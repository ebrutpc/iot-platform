import type { TenantRepository, UserRepository } from './ports.js';

/**
 * Public API of the identity module for other modules (exported from index.ts):
 * small read-only questions about tenants and users. Consumers wrap it in a
 * port of their own, so it can be replaced by a network client later.
 */
export class IdentityFacade {
  constructor(
    private readonly tenants: TenantRepository,
    private readonly users: UserRepository,
  ) {}

  async tenantExists(tenantId: string): Promise<boolean> {
    return (await this.tenants.findById(tenantId)) !== null;
  }

  /** The ids among `userIds` that belong to existing users of `tenantId`. */
  async usersInTenant(tenantId: string, userIds: string[]): Promise<string[]> {
    const users = await this.users.findByIds(userIds);
    const members = new Set(users.filter((u) => u.tenantId === tenantId).map((u) => u.id));
    return userIds.filter((id) => members.has(id));
  }
}
