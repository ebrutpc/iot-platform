import { Inject, Injectable } from '@nestjs/common';
import type { Principal } from '../../../../shared/auth/principal.js';
import { ForbiddenError } from '../../../../shared/errors/domain-error.js';
import { assertPageSize, type Page, type PageRequest } from '../../../../shared/pagination/page.js';
import { Tenant } from '../../domain/tenant.js';
import { TENANT_REPOSITORY, type TenantRepository } from '../ports.js';

/** Tenants are managed by system admins only; a company sees just its own tenant id. */
function assertSystemAdmin(actor: Principal): void {
  if (actor.role !== 'SYSTEM_ADMIN') {
    throw new ForbiddenError('Only system admins can manage tenants');
  }
}

@Injectable()
export class CreateTenant {
  constructor(@Inject(TENANT_REPOSITORY) private readonly tenants: TenantRepository) {}

  async execute(actor: Principal, name: string): Promise<Tenant> {
    assertSystemAdmin(actor);
    const tenant = Tenant.create(name);
    await this.tenants.save(tenant);
    return tenant;
  }
}

@Injectable()
export class ListTenants {
  constructor(@Inject(TENANT_REPOSITORY) private readonly tenants: TenantRepository) {}

  async execute(actor: Principal, page: PageRequest): Promise<Page<Tenant>> {
    assertSystemAdmin(actor);
    assertPageSize(page.first);
    return this.tenants.list(page);
  }
}
