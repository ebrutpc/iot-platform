import { randomUUID } from 'node:crypto';
import type { ActivityRepository, LogRepository } from '../../application/ports.js';
import type { LogEntry } from '../../domain/log-entry.js';

const TENANT_A = '00000000-0000-4000-8000-00000000000a';
const TENANT_B = '00000000-0000-4000-8000-00000000000b';
const DEVICE_1 = '00000000-0000-4000-8000-0000000000d1';
const DEVICE_2 = '00000000-0000-4000-8000-0000000000d2';
const USER_1 = '00000000-0000-4000-8000-000000000001';
const USER_2 = '00000000-0000-4000-8000-000000000002';

const at = (iso: string) => new Date(iso);
const entry = (overrides: Partial<LogEntry>): LogEntry => ({
  id: randomUUID(),
  tenantId: TENANT_A,
  deviceId: DEVICE_1,
  occurredAt: at('2026-12-05T10:00:00Z'),
  level: 'INFO',
  kind: 'DEVICE_ONLINE',
  message: 'Device went online (heartbeat)',
  details: { reason: 'HEARTBEAT' },
  ...overrides,
});

/** Behaviour every LogRepository must have (in-memory fake and PostgreSQL). */
export function describeLogRepository(name: string, setup: () => Promise<LogRepository>) {
  describe(`log repository: ${name}`, () => {
    let repo: LogRepository;

    beforeEach(async () => {
      repo = await setup();
    });

    it('round-trips an entry, and stores it once', async () => {
      const e = entry({
        level: 'WARN',
        kind: 'TELEMETRY_REJECTED',
        details: { reason: 'OUT_OF_RANGE' },
      });

      expect(await repo.saveIfAbsent(e)).toBe(true);
      expect(await repo.saveIfAbsent(e)).toBe(false);
      expect((await repo.list({}, { first: 10 })).items).toEqual([e]);
    });

    it('keeps entries that belong to no tenant (unknown sensors)', async () => {
      const e = entry({ tenantId: null, deviceId: null });
      await repo.saveIfAbsent(e);

      expect((await repo.list({}, { first: 10 })).items).toEqual([e]);
      expect((await repo.list({ tenantId: TENANT_A }, { first: 10 })).items).toEqual([]);
    });

    it('lists newest first, page by page', async () => {
      const old = entry({ occurredAt: at('2026-12-05T08:00:00Z') });
      const mid = entry({ occurredAt: at('2026-12-05T09:00:00Z') });
      const recent = entry({ occurredAt: at('2026-12-05T10:00:00Z') });
      for (const e of [mid, old, recent]) await repo.saveIfAbsent(e);

      const first = await repo.list({}, { first: 2 });
      const second = await repo.list({}, { first: 2, after: first.endCursor });

      expect(first.items.map((e) => e.id)).toEqual([recent.id, mid.id]);
      expect(first.hasNextPage).toBe(true);
      expect(second.items.map((e) => e.id)).toEqual([old.id]);
      expect(second.hasNextPage).toBe(false);
    });

    it('filters by tenant, by allowed devices and by device', async () => {
      const a1 = entry({ deviceId: DEVICE_1 });
      const a2 = entry({ deviceId: DEVICE_2, occurredAt: at('2026-12-05T10:01:00Z') });
      const b = entry({ tenantId: TENANT_B, deviceId: null });
      for (const e of [a1, a2, b]) await repo.saveIfAbsent(e);
      const ids = async (...args: Parameters<LogRepository['list']>) =>
        (await repo.list(...args)).items.map((e) => e.id);

      expect(await ids({ tenantId: TENANT_A }, { first: 10 })).toEqual([a2.id, a1.id]);
      expect(await ids({ tenantId: TENANT_A, deviceIds: [DEVICE_1] }, { first: 10 })).toEqual([
        a1.id,
      ]);
      expect(await ids({ tenantId: TENANT_A, deviceIds: [] }, { first: 10 })).toEqual([]);
      expect(await ids({}, { first: 10, deviceId: DEVICE_2 })).toEqual([a2.id]);
    });
  });
}

/** Behaviour every ActivityRepository must have (in-memory fake and PostgreSQL). */
export function describeActivityRepository(name: string, setup: () => Promise<ActivityRepository>) {
  describe(`activity repository: ${name}`, () => {
    let repo: ActivityRepository;
    const view = (userId: string, tenantId: string | null, iso: string) =>
      repo.record({ userId, tenantId, action: 'viewed_logs', occurredAt: at(iso) });

    beforeEach(async () => {
      repo = await setup();
    });

    it('lists views of a tenant newest first, page by page', async () => {
      await view(USER_1, TENANT_A, '2026-12-05T08:00:00Z');
      await view(USER_2, TENANT_A, '2026-12-05T09:00:00Z');
      await view(USER_1, TENANT_B, '2026-12-05T09:30:00Z');
      await view(USER_2, null, '2026-12-05T09:45:00Z'); // a system admin

      const first = await repo.list({ tenantId: TENANT_A }, { first: 1 });
      const second = await repo.list({ tenantId: TENANT_A }, { first: 1, after: first.endCursor });
      const all = await repo.list({}, { first: 10 });

      expect(first.items).toMatchObject([
        {
          userId: USER_2,
          tenantId: TENANT_A,
          action: 'viewed_logs',
          occurredAt: at('2026-12-05T09:00:00Z'),
        },
      ]);
      expect(second.items).toMatchObject([{ userId: USER_1 }]);
      expect(second.hasNextPage).toBe(false);
      expect(all.items).toHaveLength(4);
    });

    it('counts views per local day and hour since a moment', async () => {
      await view(USER_1, TENANT_A, '2026-12-04T09:05:00Z');
      await view(USER_2, TENANT_A, '2026-12-04T09:55:00Z');
      await view(USER_1, TENANT_A, '2026-12-04T21:30:00Z'); // 00:30 on the 5th in Istanbul
      await view(USER_1, TENANT_B, '2026-12-04T09:10:00Z');
      await view(USER_1, TENANT_A, '2026-12-01T09:00:00Z'); // before `since`

      const counts = await repo.hourlyViews(
        { tenantId: TENANT_A },
        at('2026-12-03T00:00:00Z'),
        'Europe/Istanbul',
      );

      expect(counts.sort((a, b) => a.day.localeCompare(b.day) || a.hour - b.hour)).toEqual([
        { day: '2026-12-04', hour: 12, views: 2 },
        { day: '2026-12-05', hour: 0, views: 1 },
      ]);
    });
  });
}
