import { inject } from 'vitest';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { describeDeviceRepository } from './device-repository.contract.js';
import { PrismaDeviceRepository } from './prisma-device.repository.js';

const prisma = new PrismaService(inject('databaseUrl'));

afterAll(async () => {
  await prisma.$disconnect();
});

describeDeviceRepository('Prisma / PostgreSQL', async () => {
  await prisma.$executeRawUnsafe('TRUNCATE device.device_permissions, device.devices CASCADE');
  return new PrismaDeviceRepository(prisma);
});
