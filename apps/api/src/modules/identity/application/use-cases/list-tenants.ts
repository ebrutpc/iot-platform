import { type Principal } from '../../../../shared/auth/principal.js';
import { type Page, type PageRequest, assertPageSize } from '../../../../shared/pagination/page.js';
import { type Tenant } from '../../domain/tenant.js';
import { type TenantRepository } from '../ports.js';
import { assertSystemAdmin } from '../support/require-system-admin.js';

export class ListTenants {
  constructor(private readonly tenants: TenantRepository) {}

  async execute(actor: Principal, page: PageRequest): Promise<Page<Tenant>> {
    assertSystemAdmin(actor);
    assertPageSize(page.first);
    return this.tenants.list(page);
  }
}
