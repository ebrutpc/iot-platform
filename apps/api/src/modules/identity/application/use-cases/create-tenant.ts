import { type Principal } from '../../../../shared/auth/principal.js';
import { Tenant } from '../../domain/tenant.js';
import { type TenantRepository } from '../ports.js';
import { assertSystemAdmin } from '../support/require-system-admin.js';

export class CreateTenant {
  constructor(private readonly tenants: TenantRepository) {}

  async execute(actor: Principal, name: string): Promise<Tenant> {
    assertSystemAdmin(actor);
    const tenant = Tenant.create(name);
    await this.tenants.save(tenant);
    return tenant;
  }
}
