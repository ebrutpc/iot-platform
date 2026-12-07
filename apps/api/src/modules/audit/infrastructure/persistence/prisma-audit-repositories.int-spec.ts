import { inject } from 'vitest';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import {
  describeActivityRepository,
  describeLogRepository,
} from './audit-repositories.contract.js';
import { PrismaActivityRepository, PrismaLogRepository } from './prisma-audit.repositories.js';

const prisma = new PrismaService(inject('databaseUrl'));

afterAll(async () => {
  await prisma.$disconnect();
});

describeLogRepository('Prisma / PostgreSQL', async () => {
  await prisma.$executeRawUnsafe('TRUNCATE audit.logs');
  return new PrismaLogRepository(prisma);
});

describeActivityRepository('Prisma / PostgreSQL', async () => {
  await prisma.$executeRawUnsafe('TRUNCATE audit.user_activity');
  return new PrismaActivityRepository(prisma);
});
