import { inject } from 'vitest';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { PrismaReadingRepository } from './prisma-reading.repository.js';
import { describeReadingRepository } from './reading-repository.contract.js';

const prisma = new PrismaService(inject('databaseUrl'));

afterAll(async () => {
  await prisma.$disconnect();
});

describeReadingRepository('Prisma / TimescaleDB hypertable', async () => {
  await prisma.$executeRawUnsafe('TRUNCATE telemetry.readings');
  return new PrismaReadingRepository(prisma);
});

describe('telemetry.readings', () => {
  it('is a TimescaleDB hypertable partitioned by measurement time', async () => {
    const rows = await prisma.$queryRaw<{ column_name: string }[]>`
      SELECT column_name FROM timescaledb_information.dimensions
      WHERE hypertable_schema = 'telemetry' AND hypertable_name = 'readings'`;

    expect(rows).toEqual([{ column_name: 'measured_at' }]);
  });
});
