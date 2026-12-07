const LABELS: Record<string, string> = { ONLINE: 'Online', OFFLINE: 'Offline', UNKNOWN: 'Unknown' };

export function StatusBadge({ status }: { status: string }) {
  return <span className={`badge badge-${status.toLowerCase()}`}>{LABELS[status] ?? status}</span>;
}
