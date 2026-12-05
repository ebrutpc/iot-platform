import { Injectable } from '@nestjs/common';
import { isUuid } from '../../../../platform/database/uuid.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import type { RefreshTokenRepository } from '../../application/ports.js';
import { RefreshToken } from '../../domain/refresh-token.js';

const toRow = (t: RefreshToken) => ({
  id: t.id,
  familyId: t.familyId,
  userId: t.userId,
  tokenHash: t.tokenHash,
  expiresAt: t.expiresAt,
  usedAt: t.usedAt,
  revokedAt: t.revokedAt,
});

@Injectable()
export class PrismaRefreshTokenRepository implements RefreshTokenRepository {
  constructor(private readonly prisma: PrismaService) {}

  async save(token: RefreshToken): Promise<void> {
    const row = toRow(token);
    await this.prisma.refreshToken.upsert({ where: { id: row.id }, create: row, update: row });
  }

  async findById(id: string): Promise<RefreshToken | null> {
    if (!isUuid(id)) return null;
    const row = await this.prisma.refreshToken.findUnique({ where: { id } });
    return row ? RefreshToken.restore(row) : null;
  }

  /** Conditional update + insert in one transaction: only one consumer can win. */
  async consume(used: RefreshToken, successor: RefreshToken): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.refreshToken.updateMany({
        where: { id: used.id, usedAt: null },
        data: { usedAt: used.usedAt },
      });
      if (count === 0) return false;
      await tx.refreshToken.create({ data: toRow(successor) });
      return true;
    });
  }

  async revokeFamily(familyId: string, at: Date): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: at },
    });
  }
}
