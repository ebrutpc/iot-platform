import { Injectable } from '@nestjs/common';
import type { User as UserRow } from '../../../../platform/database/generated/client.js';
import { isUuid } from '../../../../platform/database/uuid.js';
import { isUniqueViolation, PrismaService } from '../../../../platform/database/prisma.service.js';
import { ConflictError } from '../../../../shared/errors/domain-error.js';
import { decodeCursor, toPage, type PageRequest } from '../../../../shared/pagination/page.js';
import type { UserRepository } from '../../application/ports.js';
import { Email } from '../../domain/email.js';
import type { UserListScope } from '../../domain/user-access.policy.js';
import { User } from '../../domain/user.js';
import { afterCursor, pageOrder } from '../../../../platform/database/keyset.js';

const toDomain = (row: UserRow) => User.restore({ ...row, email: Email.create(row.email) });

@Injectable()
export class PrismaUserRepository implements UserRepository {
  constructor(private readonly prisma: PrismaService) {}

  async save(user: User): Promise<void> {
    const data = {
      email: user.email.value,
      displayName: user.displayName,
      role: user.role,
      passwordHash: user.passwordHash,
    };
    try {
      await this.prisma.user.upsert({
        where: { id: user.id },
        create: { id: user.id, tenantId: user.tenantId, createdAt: user.createdAt, ...data },
        update: data,
      });
    } catch (error) {
      if (isUniqueViolation(error, 'email')) {
        throw new ConflictError('A user with this e-mail already exists');
      }
      throw error;
    }
  }

  async findById(id: string): Promise<User | null> {
    if (!isUuid(id)) return null;
    const row = await this.prisma.user.findUnique({ where: { id } });
    return row ? toDomain(row) : null;
  }

  async findByIds(ids: string[]): Promise<User[]> {
    const rows = await this.prisma.user.findMany({ where: { id: { in: ids.filter(isUuid) } } });
    return rows.map(toDomain);
  }

  async findByEmail(email: Email): Promise<User | null> {
    const row = await this.prisma.user.findUnique({ where: { email: email.value } });
    return row ? toDomain(row) : null;
  }

  async list(scope: UserListScope, page: PageRequest) {
    const rows = await this.prisma.user.findMany({
      where: {
        // tenantId is always part of the query when the scope has one: the
        // tenant boundary is enforced here, not left to callers to remember.
        ...(scope.tenantId !== undefined && { tenantId: scope.tenantId }),
        ...(!scope.includeSystemAdmins && { role: { not: 'SYSTEM_ADMIN' as const } }),
        ...(page.after && afterCursor(decodeCursor(page.after))),
      },
      orderBy: pageOrder,
      take: page.first + 1,
    });
    return toPage(rows.map(toDomain), page.first);
  }
}
