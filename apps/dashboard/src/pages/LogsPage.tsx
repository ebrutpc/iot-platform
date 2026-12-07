import { useState } from 'react';
import type { Api } from '../api/client';
import { formatTime } from '../lib/format';
import { href } from '../lib/route';
import { useAsync } from '../lib/use-async';

interface LogEntry {
  id: string;
  occurredAt: string;
  level: string;
  kind: string;
  message: string;
  deviceId: string | null;
}
interface LogPage {
  logs: { nodes: LogEntry[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } };
}

const LOGS = `query ($after: String) {
  logs(first: 50, after: $after) {
    nodes { id occurredAt level kind message deviceId }
    pageInfo { hasNextPage endCursor }
  }
}`;

export function LogsPage({ api }: { api: Api }) {
  const first = useAsync(() => api.query<LogPage>(LOGS, { after: null }), [api]);
  const [older, setOlder] = useState<LogPage['logs'][]>([]);
  const [loadingMore, setLoadingMore] = useState(false);

  if (first.error)
    return (
      <p role="alert" className="error">
        {first.error.message}
      </p>
    );
  if (!first.data) return <p className="muted">Loading logs…</p>;

  const pages = [first.data.logs, ...older];
  const last = pages[pages.length - 1]!;
  const entries = pages.flatMap((p) => p.nodes);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const next = await api.query<LogPage>(LOGS, { after: last.pageInfo.endCursor });
      setOlder((pages) => [...pages, next.logs]);
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <section>
      <header className="page-header">
        <h2>Logs</h2>
        <span className="muted">Newest first. Viewing this page is recorded.</span>
      </header>
      {entries.length === 0 ? (
        <p className="muted">Nothing logged yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Time</th>
              <th>Level</th>
              <th>Event</th>
              <th>Message</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.id}>
                <td className="nowrap">{formatTime(entry.occurredAt)}</td>
                <td>
                  <span className={`level level-${entry.level.toLowerCase()}`}>{entry.level}</span>
                </td>
                <td className="mono">{entry.kind}</td>
                <td>
                  {entry.deviceId ? (
                    <a href={href({ name: 'device', id: entry.deviceId })}>{entry.message}</a>
                  ) : (
                    entry.message
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {last.pageInfo.hasNextPage && (
        <button type="button" className="secondary" onClick={loadMore} disabled={loadingMore}>
          Load older entries
        </button>
      )}
    </section>
  );
}
