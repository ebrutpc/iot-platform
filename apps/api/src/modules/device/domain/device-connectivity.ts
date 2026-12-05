export type ConnectivityStatus = 'UNKNOWN' | 'ONLINE' | 'OFFLINE';
export type ConnectivityReason = 'HEARTBEAT' | 'DISCONNECTED' | 'TIMEOUT';

/** Domain event: the device went online or offline. */
export interface ConnectivityChanged {
  readonly deviceId: string;
  readonly tenantId: string;
  readonly status: Exclude<ConnectivityStatus, 'UNKNOWN'>;
  readonly previousStatus: ConnectivityStatus;
  readonly reason: ConnectivityReason;
  readonly changedAt: Date;
  readonly lastSeenAt: Date;
}

export interface ConnectivityProps {
  deviceId: string;
  tenantId: string;
  status: ConnectivityStatus;
  lastSeenAt: Date | null;
  changedAt: Date | null;
  /** Optimistic concurrency: incremented by every save. */
  version: number;
}

/**
 * Whether a device is reachable (State pattern):
 *
 *   UNKNOWN ──heartbeat──▶ ONLINE ──last will──▶ OFFLINE
 *                            ▲  └──silent too long──┘ │
 *                            └──────heartbeat─────────┘
 *
 * Separate from Device: it changes with every heartbeat, the registry rarely.
 * Only real transitions produce a ConnectivityChanged event, so consumers see
 * each change once. Signals older than what was already seen are ignored
 * (a last will that arrives after the device reconnected, for instance).
 */
export class DeviceConnectivity {
  private changes: ConnectivityChanged[] = [];

  private constructor(private readonly props: ConnectivityProps) {}

  static unknown(deviceId: string, tenantId: string): DeviceConnectivity {
    return new DeviceConnectivity({
      deviceId,
      tenantId,
      status: 'UNKNOWN',
      lastSeenAt: null,
      changedAt: null,
      version: 0,
    });
  }

  static restore(props: ConnectivityProps): DeviceConnectivity {
    return new DeviceConnectivity({ ...props });
  }

  get deviceId() {
    return this.props.deviceId;
  }
  get tenantId() {
    return this.props.tenantId;
  }
  get status() {
    return this.props.status;
  }
  get lastSeenAt() {
    return this.props.lastSeenAt;
  }
  get changedAt() {
    return this.props.changedAt;
  }
  get version() {
    return this.props.version;
  }

  heartbeat(at: Date): void {
    if (this.isOlderThanLastSeen(at)) return;
    this.props.lastSeenAt = at;
    if (this.props.status !== 'ONLINE') this.transition('ONLINE', 'HEARTBEAT', at);
  }

  /** The broker published the device's last will: its connection dropped. */
  disconnected(at: Date): void {
    if (this.props.status === 'OFFLINE' || this.isOlderThanLastSeen(at)) return;
    this.props.lastSeenAt ??= at;
    this.transition('OFFLINE', 'DISCONNECTED', at);
  }

  timeOut(now: Date, offlineAfterMs: number): void {
    const { status, lastSeenAt } = this.props;
    if (status !== 'ONLINE' || !lastSeenAt) return;
    if (now.getTime() - lastSeenAt.getTime() >= offlineAfterMs) {
      this.transition('OFFLINE', 'TIMEOUT', now);
    }
  }

  /** The events of the transitions since the last call (for the outbox). */
  pullChanges(): ConnectivityChanged[] {
    const changes = this.changes;
    this.changes = [];
    return changes;
  }

  /** Called by the repository after a successful save. */
  markSaved(): void {
    this.props.version++;
  }

  private transition(status: 'ONLINE' | 'OFFLINE', reason: ConnectivityReason, at: Date): void {
    const previousStatus = this.props.status;
    this.props.status = status;
    this.props.changedAt = at;
    this.changes.push({
      deviceId: this.props.deviceId,
      tenantId: this.props.tenantId,
      status,
      previousStatus,
      reason,
      changedAt: at,
      lastSeenAt: this.props.lastSeenAt ?? at,
    });
  }

  private isOlderThanLastSeen(at: Date): boolean {
    return this.props.lastSeenAt !== null && at < this.props.lastSeenAt;
  }
}
