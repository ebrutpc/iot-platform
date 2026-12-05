import type { Principal } from '../../../../shared/auth/principal.js';
import type { Reading, ReadingPoint } from '../../domain/reading.js';
import type { ReadingQuery } from '../../domain/reading-query.js';
import type { DeviceAccess, ReadingReader, ReadingWriter } from '../ports.js';

/** Same semantics as the TimescaleDB repository (checked by the shared contract tests). */
export class InMemoryReadingRepository implements ReadingWriter, ReadingReader {
  private readonly rows = new Map<string, Reading>();

  saveIfAbsent(reading: Reading): Promise<boolean> {
    const key = `${reading.deviceId}|${reading.measuredAt.getTime()}`;
    if (this.rows.has(key)) return Promise.resolve(false);
    this.rows.set(key, reading);
    return Promise.resolve(true);
  }

  find(query: ReadingQuery, limit: number): Promise<ReadingPoint[]> {
    const inWindow = [...this.rows.values()]
      .filter(
        (r) =>
          r.deviceId === query.deviceId && r.measuredAt >= query.from && r.measuredAt < query.to,
      )
      .sort((a, b) => a.measuredAt.getTime() - b.measuredAt.getTime());

    const bucketMs = query.bucketMs;
    if (!bucketMs) {
      return Promise.resolve(
        inWindow.slice(0, limit).map((r) => ({
          time: r.measuredAt,
          temperature: r.temperature,
          humidity: r.humidity,
          samples: 1,
        })),
      );
    }

    // Buckets aligned to the Unix epoch, like TimescaleDB's time_bucket for these widths.
    const buckets = new Map<number, Reading[]>();
    for (const r of inWindow) {
      const start = Math.floor(r.measuredAt.getTime() / bucketMs) * bucketMs;
      buckets.set(start, [...(buckets.get(start) ?? []), r]);
    }
    const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
    return Promise.resolve(
      [...buckets.entries()].slice(0, limit).map(([start, readings]) => ({
        time: new Date(start),
        temperature: average(readings.map((r) => r.temperature)),
        humidity: average(readings.map((r) => r.humidity)),
        samples: readings.length,
      })),
    );
  }
}

export class FakeDeviceAccess implements DeviceAccess {
  private readonly visible = new Set<string>();

  allow(userId: string, deviceId: string): this {
    this.visible.add(`${userId}|${deviceId}`);
    return this;
  }

  canView(actor: Principal, deviceId: string): Promise<boolean> {
    return Promise.resolve(this.visible.has(`${actor.userId}|${deviceId}`));
  }
}
