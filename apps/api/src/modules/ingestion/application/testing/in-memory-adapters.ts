import type { DevicePresenceV1 } from '../../../../contracts/device.v1.js';
import type {
  TelemetryReceivedV1,
  TelemetryRejectedV1,
} from '../../../../contracts/telemetry.v1.js';
import type { Clock, DeviceDirectory, KnownDevice, IngestionEventPublisher } from '../ports.js';

export class InMemoryDeviceDirectory implements DeviceDirectory {
  private readonly devices = new Map<string, KnownDevice>();
  lookups = 0;

  add(sensorId: string, device: KnownDevice): this {
    this.devices.set(sensorId, device);
    return this;
  }

  findBySensorId(sensorId: string): Promise<KnownDevice | null> {
    this.lookups++;
    return Promise.resolve(this.devices.get(sensorId) ?? null);
  }
}

/** Records what was published; can be told to fail, like a broker that is down. */
export class RecordingPublisher implements IngestionEventPublisher {
  readonly received: TelemetryReceivedV1[] = [];
  readonly rejected: TelemetryRejectedV1[] = [];
  readonly presence: DevicePresenceV1[] = [];
  private failure: Error | null = null;

  failWith(error: Error): void {
    this.failure = error;
  }

  publishReceived(event: TelemetryReceivedV1): Promise<void> {
    return this.record(this.received, event);
  }

  publishRejected(event: TelemetryRejectedV1): Promise<void> {
    return this.record(this.rejected, event);
  }

  publishPresence(event: DevicePresenceV1): Promise<void> {
    return this.record(this.presence, event);
  }

  private record<T>(into: T[], event: T): Promise<void> {
    if (this.failure) return Promise.reject(this.failure);
    into.push(event);
    return Promise.resolve();
  }
}

export class FixedClock implements Clock {
  constructor(public current: Date) {}

  now(): Date {
    return this.current;
  }
}
