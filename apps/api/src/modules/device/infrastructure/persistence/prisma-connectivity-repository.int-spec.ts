import { inject } from 'vitest';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import type { DeviceConnectivityChangedV1 } from '../../../../contracts/device.v1.js';
import { Device } from '../../domain/device.js';
import { SensorId } from '../../domain/sensor-id.js';
import { describeConnectivityRepository } from './connectivity-repository.contract.js';
import { PrismaConnectivityRepository } from './prisma-connectivity.repository.js';
import { PrismaDeviceRepository } from './prisma-device.repository.js';

const TENANT = '00000000-0000-4000-8000-00000000000a';
const prisma = new PrismaService(inject('databaseUrl'));

afterAll(async () => {
  await prisma.$disconnect();
});

describeConnectivityRepository('Prisma / PostgreSQL', async () => {
  await prisma.$executeRawUnsafe(
    'TRUNCATE device.outbox, device.connectivity, device.device_permissions, device.devices CASCADE',
  );
  const devices = new PrismaDeviceRepository(prisma);
  let n = 0;
  return {
    repo: new PrismaConnectivityRepository(prisma),
    newDevice: async () => {
      const device = Device.register({
        tenantId: TENANT,
        sensorId: SensorId.create(`conn_sensor_${++n}`),
        name: `sensor ${n}`,
      });
      await devices.save(device);
      return { deviceId: device.id, tenantId: TENANT };
    },
    outbox: async () => {
      const rows = await prisma.deviceOutbox.findMany({ orderBy: { seq: 'asc' } });
      return rows.map((row) => {
        const event = row.event as unknown as DeviceConnectivityChangedV1;
        return { deviceId: event.deviceId, status: event.status, reason: event.reason };
      });
    },
  };
});
