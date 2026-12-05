import type { PrismaService } from '../../../../platform/database/prisma.service.js';
import { isUuid } from '../../../../platform/database/uuid.js';
import type { ReadingReader, ReadingWriter } from '../../application/ports.js';
import type { Reading, ReadingPoint } from '../../domain/reading.js';
import type { ReadingQuery } from '../../domain/reading-query.js';

/** Readings in the telemetry.readings hypertable (TimescaleDB). */
export class PrismaReadingRepository implements ReadingWriter, ReadingReader {
  constructor(private readonly prisma: PrismaService) {}

  /** INSERT ... ON CONFLICT DO NOTHING on the primary key (device_id, measured_at). */
  async saveIfAbsent(reading: Reading): Promise<boolean> {
    const { count } = await this.prisma.reading.createMany({
      data: [reading],
      skipDuplicates: true,
    });
    return count === 1;
  }

  async find(query: ReadingQuery, limit: number): Promise<ReadingPoint[]> {
    if (!isUuid(query.deviceId)) return [];
    return query.bucketMs ? this.bucketed(query, query.bucketMs, limit) : this.raw(query, limit);
  }

  private async raw(query: ReadingQuery, limit: number): Promise<ReadingPoint[]> {
    const rows = await this.prisma.reading.findMany({
      where: { deviceId: query.deviceId, measuredAt: { gte: query.from, lt: query.to } },
      orderBy: { measuredAt: 'asc' },
      take: limit,
      select: { measuredAt: true, temperature: true, humidity: true },
    });
    return rows.map((r) => ({
      time: r.measuredAt,
      temperature: r.temperature,
      humidity: r.humidity,
      samples: 1,
    }));
  }

  /** Averages per time_bucket; values are bound as parameters (tagged template). */
  private bucketed(query: ReadingQuery, bucketMs: number, limit: number): Promise<ReadingPoint[]> {
    const width = `${bucketMs} milliseconds`;
    return this.prisma.$queryRaw<ReadingPoint[]>`
      SELECT time_bucket(${width}::interval, measured_at) AS "time",
             avg(temperature)::float8                     AS "temperature",
             avg(humidity)::float8                        AS "humidity",
             count(*)::int                                AS "samples"
      FROM telemetry.readings
      WHERE device_id = ${query.deviceId}::uuid
        AND measured_at >= ${query.from}
        AND measured_at < ${query.to}
      GROUP BY 1
      ORDER BY 1
      LIMIT ${limit}`;
  }
}
