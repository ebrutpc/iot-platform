import { Args, ID, Resolver, Subscription } from '@nestjs/graphql';
import type { DeviceConnectivityChangedV1 } from '../../../../contracts/device.v1.js';
import type { TelemetryReceivedV1 } from '../../../../contracts/telemetry.v1.js';
import { CurrentPrincipal } from '../../../../platform/auth/auth.decorators.js';
import type { Principal } from '../../../../shared/auth/principal.js';
import { WatchConnectivity } from '../../application/use-cases/watch-connectivity.js';
import { WatchDeviceTelemetry } from '../../application/use-cases/watch-device-telemetry.js';
import { ConnectivityChangeType, LiveReadingType } from './types.js';

/** Subscriptions (graphql-ws). The connection is authenticated in onConnect. */
@Resolver()
export class RealtimeResolver {
  constructor(
    private readonly watchTelemetry: WatchDeviceTelemetry,
    private readonly watchConnectivity: WatchConnectivity,
  ) {}

  @Subscription(() => LiveReadingType, {
    description: 'Readings of a device as they arrive. NOT_FOUND if the device is not visible.',
    resolve: (event: TelemetryReceivedV1) => LiveReadingType.from(event),
  })
  telemetryReceived(
    @CurrentPrincipal() actor: Principal,
    @Args('deviceId', { type: () => ID }) deviceId: string,
  ): Promise<AsyncIterableIterator<TelemetryReceivedV1>> {
    return this.watchTelemetry.execute(actor, deviceId);
  }

  @Subscription(() => ConnectivityChangeType, {
    description: 'Devices going online or offline: one device, or all the caller can see.',
    resolve: (event: DeviceConnectivityChangedV1) => ConnectivityChangeType.from(event),
  })
  deviceConnectivityChanged(
    @CurrentPrincipal() actor: Principal,
    @Args('deviceId', { type: () => ID, nullable: true }) deviceId?: string | null,
  ): Promise<AsyncIterableIterator<DeviceConnectivityChangedV1>> {
    return this.watchConnectivity.execute(actor, deviceId ?? null);
  }
}
