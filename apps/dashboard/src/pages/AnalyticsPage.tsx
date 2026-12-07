import { useState } from 'react';
import type { Api } from '../api/client';
import { BarChart } from '../components/BarChart';
import { Heatmap } from '../components/Heatmap';
import { formatHour, formatTime } from '../lib/format';
import { useAsync } from '../lib/use-async';

interface Analytics {
  logViewAnalytics: {
    from: string;
    to: string;
    timeZone: string;
    totalViews: number;
    hourly: number[];
    heatmap: number[][];
    forecast: number[];
    peakHours: number[];
  };
  logViews: { nodes: { userId: string; action: string; timestamp: string }[] };
}

const ANALYTICS = `query ($days: Int!, $timeZone: String!) {
  logViewAnalytics(days: $days, timeZone: $timeZone) {
    from to timeZone totalViews hourly heatmap forecast peakHours
  }
  logViews(first: 10) { nodes { userId action timestamp } }
}`;

const PERIODS = [7, 28, 90];

/** When people read the logs, and when they are expected to tomorrow (admins only). */
export function AnalyticsPage({ api, timeZone }: { api: Api; timeZone: string }) {
  const [days, setDays] = useState(28);
  const result = useAsync(
    () => api.query<Analytics>(ANALYTICS, { days, timeZone }),
    [api, days, timeZone],
  );

  if (result.error)
    return (
      <p role="alert" className="error">
        {result.error.message}
      </p>
    );
  if (!result.data) return <p className="muted">Loading analytics…</p>;

  const { logViewAnalytics: a, logViews } = result.data;
  return (
    <section>
      <header className="page-header">
        <div>
          <h2>Log views</h2>
          <span className="muted">
            {a.from} – {a.to}, {a.timeZone}
          </span>
        </div>
        <div className="segmented" role="group" aria-label="Period">
          {PERIODS.map((d) => (
            <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)}>
              {d} days
            </button>
          ))}
        </div>
      </header>

      <div className="tiles">
        <div className="tile">
          <span className="muted">Views</span>
          <strong data-testid="total-views">{a.totalViews}</strong>
        </div>
        <div className="tile">
          <span className="muted">Busiest hours tomorrow</span>
          <strong data-testid="peak-hours">{a.peakHours.map(formatHour).join(', ') || '—'}</strong>
        </div>
      </div>

      <div className="grid-2">
        <BarChart label="Views per hour" values={a.hourly} />
        <BarChart
          label="Expected views tomorrow"
          values={a.forecast}
          highlight={a.peakHours}
          format={(v) => v.toFixed(1)}
        />
      </div>
      <Heatmap label="Views by weekday and hour" rows={a.heatmap} />

      <h3>Recent views</h3>
      <table>
        <thead>
          <tr>
            <th>When</th>
            <th>User</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          {logViews.nodes.map((view) => (
            <tr key={`${view.userId}-${view.timestamp}`}>
              <td>{formatTime(view.timestamp)}</td>
              <td className="mono">{view.userId}</td>
              <td className="mono">{view.action}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
