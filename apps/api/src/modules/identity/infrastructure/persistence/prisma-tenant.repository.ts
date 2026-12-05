import { Injectable } from '@nestjs/common';
import type { Tenant as TenantRow } from '../../../../platform/database/generated/client.js';
import { isUuid } from '../../../../platform/database/uuid.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { decodeCursor, toPage, type PageRequest } from '../../../../shared/pagination/page.js';
import type { TenantRepository } from '../../application/ports.js';
import { Tenant } from '../../domain/tenant.js';
import { afterCursor, pageOrder } from '../../../../platform/database/keyset.js';

const toDomain = (row: TenantRow) => Tenant.restore(row);

@Injectable()
export class PrismaTenantRepository implements TenantRepository {
  constructor(private readonly prisma: PrismaService) {}

  async save(tenant: Tenant): Promise<void> {
    const data = { name: tenant.name, createdAt: tenant.createdAt };
    await this.prisma.tenant.upsert({
      where: { id: tenant.id },
      create: { id: tenant.id, ...data },
      update: { name: data.name },
    });
  }

  async findById(id: string): Promise<Tenant | null> {
    if (!isUuid(id)) return null;
    const row = await this.prisma.tenant.findUnique({ where: { id } });
    return row ? toDomain(row) : null;
  }

  async list(page: PageRequest) {
    const rows = await this.prisma.tenant.findMany({
      where: page.after ? afterCursor(decodeCursor(page.after)) : {},
      orderBy: pageOrder,
      take: page.first + 1,
    });
    return toPage(rows.map(toDomain), page.first);
  }
}
