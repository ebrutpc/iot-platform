import { ValidationError } from '../../../shared/errors/domain-error.js';

/*
 * When do users look at the logs? Pure functions over hourly view counts, so
 * the analysis is tested without a database and the store only aggregates.
 */

/** Views in one hour of one local day (`day`: YYYY-MM-DD in the window's time zone). */
export interface HourlyViews {
  day: string;
  hour: number;
  views: number;
}

export interface LogViewReport {
  totalViews: number;
  /** Views per hour of the day, 0–23. */
  hourly: number[];
  /** Views per weekday (0 = Monday) and hour. */
  heatmap: number[][];
  /** Expected views per hour tomorrow. */
  forecast: number[];
  /** The busiest expected hours tomorrow, busiest first (at most PEAK_HOURS). */
  peakHours: number[];
}

export const ANALYTICS_LIMITS = { maxDays: 90 } as const;
const HOURS = 24;
const PEAK_HOURS = 3;
/** Weight of the most recent day in the forecast (exponential smoothing). */
const SMOOTHING = 0.5;
const DAY_MS = 86_400_000;

/**
 * The local days to analyse, in `timeZone`: the `days` complete days before
 * today (the forecast's history) and today so far (counted, not forecast from:
 * half a day would pull the forecast down).
 */
export class AnalyticsWindow {
  private constructor(
    readonly timeZone: string,
    /** Complete local days, oldest first. */
    readonly days: readonly string[],
    readonly today: string,
    readonly tomorrow: string,
    /** Lower bound for fetching (covers any UTC offset); views outside `days` are ignored. */
    readonly since: Date,
  ) {}

  static create({ days, timeZone, now }: { days: number; timeZone: string; now: Date }) {
    if (!Number.isInteger(days) || days < 1 || days > ANALYTICS_LIMITS.maxDays) {
      throw new ValidationError(`days must be between 1 and ${ANALYTICS_LIMITS.maxDays}`);
    }
    const today = localDate(now, timeZone);
    const window = Array.from({ length: days }, (_, i) => addDays(today, i - days));
    return new AnalyticsWindow(
      timeZone,
      window,
      today,
      addDays(today, 1),
      new Date(now.getTime() - (days + 1) * DAY_MS),
    );
  }
}

export function analyzeLogViews(views: readonly HourlyViews[], window: AnalyticsWindow) {
  const counted = [...window.days, window.today];
  const dayIndex = new Map(counted.map((day, i) => [day, i]));
  // Views per counted day and hour; days without views stay 0.
  const grid = counted.map(() => new Array<number>(HOURS).fill(0));
  const heatmap = Array.from({ length: 7 }, () => new Array<number>(HOURS).fill(0));

  for (const { day, hour, views: count } of views) {
    const i = dayIndex.get(day);
    if (i === undefined) continue;
    grid[i]![hour]! += count;
    heatmap[weekday(day)]![hour]! += count;
  }

  const hourly = range(HOURS).map((h) => sum(grid.map((row) => row[h]!)));
  const history = grid.slice(0, window.days.length); // complete days only
  const forecast = range(HOURS).map((h) => smooth(history.map((row) => row[h]!)));
  const report: LogViewReport = {
    totalViews: sum(hourly),
    hourly,
    heatmap,
    forecast,
    peakHours: range(HOURS)
      .filter((h) => forecast[h]! > 0)
      .sort((a, b) => forecast[b]! - forecast[a]! || a - b)
      .slice(0, PEAK_HOURS),
  };
  return report;
}

/** Exponentially weighted moving average of a daily series (oldest first). */
function smooth(series: number[]): number {
  return series.reduce(
    (level, value, i) => (i === 0 ? value : SMOOTHING * value + (1 - SMOOTHING) * level),
    0,
  );
}

function localDate(instant: Date, timeZone: string): string {
  try {
    // en-CA formats as YYYY-MM-DD.
    return new Intl.DateTimeFormat('en-CA', { timeZone, dateStyle: 'short' }).format(instant);
  } catch {
    throw new ValidationError(`Unknown time zone: ${timeZone}`);
  }
}

function addDays(day: string, delta: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + delta * DAY_MS).toISOString().slice(0, 10);
}

/** 0 = Monday … 6 = Sunday. */
function weekday(day: string): number {
  return (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
