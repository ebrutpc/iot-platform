import { ValidationError } from '../../../shared/errors/domain-error.js';
import { AnalyticsWindow, analyzeLogViews, type HourlyViews } from './log-view-analytics.js';

// Saturday 5 December 2026, 10:00 UTC (13:00 in Istanbul).
const NOW = new Date('2026-12-05T10:00:00Z');

describe('AnalyticsWindow', () => {
  it('covers the complete local days before today, oldest first, and today', () => {
    const window = AnalyticsWindow.create({ days: 3, timeZone: 'Europe/Istanbul', now: NOW });

    expect(window.days).toEqual(['2026-12-02', '2026-12-03', '2026-12-04']);
    expect(window.today).toBe('2026-12-05');
    expect(window.tomorrow).toBe('2026-12-06');
    // Generous lower bound for the query (any offset); days outside are ignored.
    expect(window.since.getTime()).toBeLessThanOrEqual(Date.parse('2026-12-01T21:00:00Z'));
  });

  it('uses the local calendar: 23:30 UTC is already the next day in Istanbul', () => {
    const window = AnalyticsWindow.create({
      days: 1,
      timeZone: 'Europe/Istanbul',
      now: new Date('2026-12-05T23:30:00Z'),
    });

    expect(window.days).toEqual(['2026-12-05']);
  });

  it.each([0, 91, 2.5])('refuses %s days', (days) => {
    expect(() => AnalyticsWindow.create({ days, timeZone: 'UTC', now: NOW })).toThrow(
      ValidationError,
    );
  });

  it('refuses an unknown time zone', () => {
    expect(() => AnalyticsWindow.create({ days: 7, timeZone: 'Mars/Olympus', now: NOW })).toThrow(
      ValidationError,
    );
  });
});

describe('analyzeLogViews', () => {
  const window = AnalyticsWindow.create({ days: 3, timeZone: 'UTC', now: NOW });
  // Wednesday 2, Thursday 3, Friday 4 December.
  const views: HourlyViews[] = [
    { day: '2026-12-02', hour: 9, views: 2 },
    { day: '2026-12-03', hour: 9, views: 4 },
    { day: '2026-12-04', hour: 9, views: 6 },
    { day: '2026-12-04', hour: 14, views: 3 },
    { day: '2026-12-05', hour: 9, views: 50 }, // today (Saturday): counted, not forecast from
    { day: '2026-11-20', hour: 9, views: 50 }, // before the window, ignored
  ];
  const report = analyzeLogViews(views, window);

  it('counts views per hour of the day, today included', () => {
    expect(report.totalViews).toBe(65);
    expect(report.hourly[9]).toBe(62);
    expect(report.hourly[14]).toBe(3);
    expect(report.hourly).toHaveLength(24);
  });

  it('counts views per weekday (Monday first) and hour', () => {
    expect(report.heatmap).toHaveLength(7);
    expect(report.heatmap[2]![9]).toBe(2); // Wednesday
    expect(report.heatmap[3]![9]).toBe(4); // Thursday
    expect(report.heatmap[4]![9]).toBe(6); // Friday
    expect(report.heatmap[4]![14]).toBe(3);
    expect(report.heatmap[5]![9]).toBe(50); // Saturday: today
  });

  it('forecasts tomorrow per hour from complete days, recent days weighing more (EWMA)', () => {
    // alpha 0.5 by default: 2 → 3 → 4.5 for 9:00; 0 → 0 → 1.5 for 14:00.
    expect(report.forecast[9]).toBeCloseTo(4.5);
    expect(report.forecast[14]).toBeCloseTo(1.5);
    expect(report.forecast[3]).toBe(0);
  });

  it('names the busiest expected hours, busiest first, leaving out empty hours', () => {
    expect(report.peakHours).toEqual([9, 14]);
  });

  it('reports zeros, not errors, when nobody viewed the logs', () => {
    const empty = analyzeLogViews([], window);

    expect(empty.totalViews).toBe(0);
    expect(empty.peakHours).toEqual([]);
    expect(empty.forecast.every((v) => v === 0)).toBe(true);
  });
});
