import { Injectable } from '@nestjs/common';
import type {
  Device as DeviceRow,
  DevicePermission as PermissionRow,
} from '../../../../platform/database/generated/client.js';
import { afterCursor, pageOrder } from '../../../../platform/database/keyset.js';
import { isUuid } from '../../../../platform/database/uuid.js';
import { isUniqueViolation, PrismaService } from '../../../../platform/database/prisma.service.js';
import { ConflictError } from '../../../../shared/errors/domain-error.js';
import { decodeCursor, toPage, type PageRequest } from '../../../../shared/pagination/page.js';
import type { DeviceRepository } from '../../application/ports.js';
import type { DeviceListScope } from '../../domain/device-access.policy.js';
import { Device } from '../../domain/device.js';
import { SensorId } from '../../domain/sensor-id.js';

const withPermissions = {
  permissions: { select: { userId: true }, orderBy: { grantedAt: 'asc' } },
} as const;

const toDomain = (row: DeviceRow & { permissions: Pick<PermissionRow, 'userId'>[] }) =>
  Device.restore({
    ...row,
    sensorId: SensorId.create(row.sensorId),
    permittedUserIds: row.permissions.map((p) => p.userId),
  });

@Injectable()
export class PrismaDeviceRepository implements DeviceRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Device row and its permission set are written in one transaction. */
  async save(device: Device): Promise<void> {
    const data = {
      name: device.name,
      status: device.status,
      credentialsIssuedAt: device.credentialsIssuedAt,
      deactivatedAt: device.deactivatedAt,
    };
    const userIds = [...device.permittedUserIds];
    try {
      await this.prisma.$transaction([
        this.prisma.device.upsert({
          where: { id: device.id },
          create: {
            id: device.id,
            tenantId: device.tenantId,
            sensorId: device.sensorId.value,
            createdAt: device.createdAt,
            ...data,
          },
          update: data,
        }),
        this.prisma.devicePermission.deleteMany({
          where: { deviceId: device.id, userId: { notIn: userIds } },
        }),
        this.prisma.devicePermission.createMany({
          data: userIds.map((userId) => ({ deviceId: device.id, userId })),
          skipDuplicates: true,
        }),
      ]);
    } catch (error) {
      if (isUniqueViolation(error, 'sensor_id')) {
        throw new ConflictError('A device with this sensor id already exists');
      }
      throw error;
    }
  }

  async findById(id: string): Promise<Device | null> {
    if (!isUuid(id)) return null;
    const row = await this.prisma.device.findUnique({ where: { id }, include: withPermissions });
    return row ? toDomain(row) : null;
  }

  async findBySensorId(sensorId: string): Promise<Device | null> {
    const row = await this.prisma.device.findUnique({
      where: { sensorId },
      include: withPermissions,
    });
    return row ? toDomain(row) : null;
  }

  async listIdsPermittedTo(userId: string): Promise<string[]> {
    const rows = await this.prisma.devicePermission.findMany({
      where: { userId },
      select: { deviceId: true },
    });
    return rows.map((r) => r.deviceId);
  }

  async list(scope: DeviceListScope, page: PageRequest) {
    const rows = await this.prisma.device.findMany({
      where: {
        ...(scope.tenantId !== undefined && { tenantId: scope.tenantId }),
        ...(scope.permittedUserId && {
          permissions: { some: { userId: scope.permittedUserId } },
        }),
        ...(page.after && afterCursor(decodeCursor(page.after))),
      },
      include: withPermissions,
      orderBy: pageOrder,
      take: page.first + 1,
    });
    return toPage(rows.map(toDomain), page.first);
  }
}
