import { accept, refuse, type Checked } from './rejection.js';

/** HEARTBEAT: the device is alive. DISCONNECTED: its connection dropped. */
export type PresenceKind = 'HEARTBEAT' | 'DISCONNECTED';

const STATUSES: Record<string, PresenceKind> = { online: 'HEARTBEAT', offline: 'DISCONNECTED' };

/**
 * Reads a presence signal. Heartbeats carry no required payload. A status is
 * "online" or "offline", as plain text or {"status": "..."}; devices register
 * "offline" as their MQTT last will, which the broker publishes when the
 * connection drops without a clean disconnect.
 */
export function parsePresenceSignal(
  channel: 'heartbeat' | 'status',
  payload: Uint8Array,
): Checked<PresenceKind> {
  if (channel === 'heartbeat') return accept('HEARTBEAT');

  const text = new TextDecoder().decode(payload).trim();
  const status = readStatus(text)?.toLowerCase();
  const kind = status === undefined ? undefined : STATUSES[status];
  return kind ? accept(kind) : refuse('SCHEMA_VIOLATION', 'status must be "online" or "offline"');
}

function readStatus(text: string): string | undefined {
  if (!text.startsWith('{')) return text;
  try {
    const { status } = JSON.parse(text) as { status?: unknown };
    return typeof status === 'string' ? status : undefined;
  } catch {
    return undefined;
  }
}
