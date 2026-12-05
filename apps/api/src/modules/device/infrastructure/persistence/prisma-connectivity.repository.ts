import { Injectable } from '@nestjs/common';
import type { DeviceConnectivity as ConnectivityRow } from '../../../../platform/database/generated/client.js';
import { isUniqueViolation, PrismaService } from '../../../../platform/database/prisma.service.js';
import { appendToOutbox } from '../../../../platform/messaging/outbox/outbox.js';
import { ConcurrencyConflictError } from '../../../../shared/errors/concurrency-conflict-error.js';
import type { ConnectivityRepository } from '../../application/ports.js';
import { DeviceConnectivity } from '../../domain/device-connectivity.js';
import { connectivityChangedMessage } from '../messaging/connectivity-changed-event.js';

export const DEVICE_OUTBOX_TABLE = 'device.outbox';

const toDomain = (row: ConnectivityRow) => DeviceConnectivity.restore(row);

@Injectable()
export class PrismaConnectivityRepository implements ConnectivityRepository {
  constructor(private readonly prisma: PrismaService) {}

  async find(deviceId: string): Promise<DeviceConnectivity | null> {
    const row = await this.prisma.deviceConnectivity.findUnique({ where: { deviceId } });
    return row ? toDomain(row) : null;
  }

  async findOnlineSilentSince(cutoff: Date, limit: number): Promise<DeviceConnectivity[]> {
    const rows = await this.prisma.deviceConnectivity.findMany({
      where: { status: 'ONLINE', lastSeenAt: { lt: cutoff } },
      orderBy: { lastSeenAt: 'asc' },
      take: limit,
    });
    return rows.map(toDomain);
  }

  async save(connectivity: DeviceConnectivity): Promise<void> {
    const { deviceId, tenantId, status, lastSeenAt, changedAt, version } = connectivity;
    const state = { status, lastSeenAt, changedAt, version: version + 1 };
    const changes = connectivity.pullChanges();

    try {
      await this.prisma.$transaction(async (tx) => {
        if (version === 0) {
          await tx.deviceConnectivity.create({ data: { deviceId, tenantId, ...state } });
        } else {
          const { count } = await tx.deviceConnectivity.updateMany({
            where: { deviceId, version },
            data: state,
          });
          if (count === 0) throw new ConcurrencyConflictError('Device connectivity');
        }
        await appendToOutbox(tx, DEVICE_OUTBOX_TABLE, changes.map(connectivityChangedMessage));
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConcurrencyConflictError('Device connectivity');
      throw error;
    }
    connectivity.markSaved();
  }
}
