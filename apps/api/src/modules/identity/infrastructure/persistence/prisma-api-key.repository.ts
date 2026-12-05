import { Injectable } from '@nestjs/common';
import { isUuid } from '../../../../platform/database/uuid.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import type { ApiKeyRepository } from '../../application/ports.js';
import { ApiKey } from '../../domain/api-key.js';
import { pageOrder } from '../../../../platform/database/keyset.js';

@Injectable()
export class PrismaApiKeyRepository implements ApiKeyRepository {
  constructor(private readonly prisma: PrismaService) {}

  async save(apiKey: ApiKey): Promise<void> {
    await this.prisma.apiKey.upsert({
      where: { id: apiKey.id },
      create: {
        id: apiKey.id,
        ownerId: apiKey.ownerId,
        name: apiKey.name,
        prefix: apiKey.prefix,
        secretHash: apiKey.secretHash,
        createdAt: apiKey.createdAt,
        revokedAt: apiKey.revokedAt,
      },
      update: { name: apiKey.name, revokedAt: apiKey.revokedAt },
    });
  }

  async findById(id: string): Promise<ApiKey | null> {
    if (!isUuid(id)) return null;
    const row = await this.prisma.apiKey.findUnique({ where: { id } });
    return row ? ApiKey.restore(row) : null;
  }

  async findByPrefix(prefix: string): Promise<ApiKey | null> {
    const row = await this.prisma.apiKey.findUnique({ where: { prefix } });
    return row ? ApiKey.restore(row) : null;
  }

  async listByOwner(ownerId: string): Promise<ApiKey[]> {
    const rows = await this.prisma.apiKey.findMany({ where: { ownerId }, orderBy: pageOrder });
    return rows.map((row) => ApiKey.restore(row));
  }
}
