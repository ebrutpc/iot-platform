import type { Principal } from '../../../../shared/auth/principal.js';
import { ForbiddenError } from '../../../../shared/errors/domain-error.js';
import type { LogEntry } from '../../domain/log-entry.js';
import {
  FixedClock,
  FixedDeviceAccess,
  InMemoryActivityRepository,
  InMemoryLogRepository,
} from '../testing/in-memory-adapters.js';
import { GetLogViewAnalytics } from './get-log-view-analytics.js';
import { ListLogViews } from './list-log-views.js';
import { RecordLogEntry } from './record-log-entry.js';
import { ViewLogs } from './view-logs.js';

const root: Principal = { userId: 'root', tenantId: null, role: 'SYSTEM_ADMIN' };
const ada: Principal = { userId: 'ada', tenantId: 'tenant-a', role: 'COMPANY_ADMIN' };
const uma: Principal = { userId: 'uma', tenantId: 'tenant-a', role: 'USER' };
const bob: Principal = { userId: 'bob', tenantId: 'tenant-b', role: 'COMPANY_ADMIN' };

const NOW = new Date('2026-12-05T10:00:00Z');
let n = 0;
const entry = (tenantId: string | null, deviceId: string | null, minute: number): LogEntry => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
  tenantId,
  deviceId,
  occurredAt: new Date(Date.UTC(2026, 11, 5, 9, minute)),
  level: 'INFO',
  kind: 'DEVICE_ONLINE',
  message: 'Device went online',
  details: {},
});

function setup() {
  const logs = new InMemoryLogRepository();
  const activity = new InMemoryActivityRepository();
  const clock = new FixedClock(NOW);
  const devices = new FixedDeviceAccess({ uma: ['d-a1'] });
  return {
    logs,
    activity,
    clock,
    record: new RecordLogEntry(logs),
    view: new ViewLogs(logs, activity, devices, clock),
    views: new ListLogViews(activity),
    analytics: new GetLogViewAnalytics(activity, clock),
  };
}

async function seed(record: RecordLogEntry) {
  await record.execute(entry('tenant-a', 'd-a1', 1));
  await record.execute(entry('tenant-a', 'd-a2', 2));
  await record.execute(entry('tenant-b', 'd-b1', 3));
  await record.execute(entry(null, null, 4)); // unknown sensor: no tenant
}

describe('RecordLogEntry', () => {
  it('stores an entry once, however often its event is delivered', async () => {
    const { record, logs } = setup();
    const e = entry('tenant-a', 'd-a1', 1);

    expect(await record.execute(e)).toBe(true);
    expect(await record.execute(e)).toBe(false);
    expect(logs.entries).toHaveLength(1);
  });
});

describe('ViewLogs', () => {
  it('shows a system admin every entry, newest first', async () => {
    const { record, view } = setup();
    await seed(record);

    const page = await view.execute(root, { first: 10 });

    expect(page.items.map((e) => e.deviceId)).toEqual([null, 'd-b1', 'd-a2', 'd-a1']);
  });

  it('shows a company admin only their tenant', async () => {
    const { record, view } = setup();
    await seed(record);

    const page = await view.execute(ada, { first: 10, tenantId: 'tenant-b' });

    expect(page.items.map((e) => e.deviceId)).toEqual(['d-a2', 'd-a1']);
  });

  it('shows a user only the devices they were given access to', async () => {
    const { record, view } = setup();
    await seed(record);

    expect((await view.execute(uma, { first: 10 })).items.map((e) => e.deviceId)).toEqual(['d-a1']);
    expect((await view.execute(uma, { first: 10, deviceId: 'd-a2' })).items).toEqual([]);
  });

  it('records every view in the case format: who, when, viewed_logs', async () => {
    const { view, activity } = setup();

    await view.execute(uma, { first: 10 });
    await view.execute(ada, { first: 10 });

    expect(activity.records).toMatchObject([
      { userId: 'uma', tenantId: 'tenant-a', action: 'viewed_logs', occurredAt: NOW },
      { userId: 'ada', tenantId: 'tenant-a', action: 'viewed_logs', occurredAt: NOW },
    ]);
  });

  it('records nothing when the request is invalid', async () => {
    const { view, activity } = setup();

    await expect(view.execute(uma, { first: 0 })).rejects.toThrow();
    expect(activity.records).toEqual([]);
  });
});

describe('ListLogViews', () => {
  it('lets a company admin see who viewed the logs in their tenant, newest first', async () => {
    const { view, views, clock } = setup();
    await view.execute(uma, { first: 1 });
    clock.current = new Date('2026-12-05T11:00:00Z');
    await view.execute(ada, { first: 1 });
    await view.execute(bob, { first: 1 });
    await view.execute(root, { first: 1 });

    const page = await views.execute(ada, { first: 10 });

    expect(page.items.map((r) => r.userId)).toEqual(['ada', 'uma']);
  });

  it('hides a system admin from tenant reviews but not from other system admins', async () => {
    const { view, views } = setup();
    await view.execute(root, { first: 1 });

    expect((await views.execute(ada, { first: 10 })).items).toEqual([]);
    expect((await views.execute(root, { first: 10 })).items.map((r) => r.userId)).toEqual(['root']);
  });

  it('is not for users', async () => {
    const { views } = setup();

    await expect(views.execute(uma, { first: 10 })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('GetLogViewAnalytics', () => {
  it('analyses the views of the caller’s tenant over the last days', async () => {
    const { view, analytics, clock } = setup();
    // Two views on 2 December at 09:xx UTC, one on 4 December at 14:xx, one by another tenant.
    for (const [at, who] of [
      ['2026-12-02T09:05:00Z', uma],
      ['2026-12-02T09:40:00Z', ada],
      ['2026-12-04T14:10:00Z', uma],
      ['2026-12-04T09:00:00Z', bob],
    ] as const) {
      clock.current = new Date(at);
      await view.execute(who, { first: 1 });
    }
    clock.current = NOW;

    const report = await analytics.execute(ada, { days: 7, timeZone: 'UTC' });

    expect(report).toMatchObject({
      totalViews: 3,
      from: '2026-11-28',
      to: '2026-12-05',
      timeZone: 'UTC',
    });
    expect(report.hourly[9]).toBe(2);
    expect(report.hourly[14]).toBe(1);
    expect(report.peakHours).toEqual([14, 9]); // fewer views, but more recent: they weigh more
  });

  it('counts in the requested time zone', async () => {
    const { view, analytics, clock } = setup();
    clock.current = new Date('2026-12-04T09:05:00Z');
    await view.execute(ada, { first: 1 });
    clock.current = NOW;

    const report = await analytics.execute(ada, { days: 7, timeZone: 'Europe/Istanbul' });

    expect(report.hourly[12]).toBe(1); // 09:05 UTC = 12:05 in Istanbul
  });

  it('is not for users', async () => {
    const { analytics } = setup();

    await expect(analytics.execute(uma, {})).rejects.toBeInstanceOf(ForbiddenError);
  });
});
