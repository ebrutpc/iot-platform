import { PubSub } from 'graphql-subscriptions';
import type { DeviceConnectivityChangedV1 } from '../../../../contracts/device.v1.js';
import type { TelemetryReceivedV1 } from '../../../../contracts/telemetry.v1.js';
import type { Principal } from '../../../../shared/auth/principal.js';
import type { DeviceAccess, LiveFeed } from '../ports.js';

/** A feed the test publishes into. */
export class FakeLiveFeed implements LiveFeed {
  private readonly pubSub = new PubSub();

  telemetry(): AsyncIterator<TelemetryReceivedV1> {
    return this.pubSub.asyncIterableIterator<TelemetryReceivedV1>('telemetry');
  }
  connectivity(): AsyncIterator<DeviceConnectivityChangedV1> {
    return this.pubSub.asyncIterableIterator<DeviceConnectivityChangedV1>('connectivity');
  }
  emitTelemetry(event: TelemetryReceivedV1): Promise<void> {
    return this.pubSub.publish('telemetry', event);
  }
  emitConnectivity(event: DeviceConnectivityChangedV1): Promise<void> {
    return this.pubSub.publish('connectivity', event);
  }
}

/** Grants access to the listed devices, to everyone. */
export class FixedDeviceAccess implements DeviceAccess {
  readonly checks: string[] = [];

  constructor(private readonly visible: readonly string[]) {}

  canView(_actor: Principal, deviceId: string): Promise<boolean> {
    this.checks.push(deviceId);
    return Promise.resolve(this.visible.includes(deviceId));
  }
}
