import { Module } from '@nestjs/common';
import type Pulsar from 'pulsar-client';
import { DEVICE_CONNECTIVITY_CHANGED_V1 } from '../../contracts/device.v1.js';
import { TELEMETRY_RAW_V1 } from '../../contracts/telemetry.v1.js';
import { provideClass } from '../../platform/di/provide-class.js';
import { GraphqlPubSub } from '../../platform/graphql/pubsub.js';
import type { MessageHandler } from '../../platform/messaging/pulsar-consumer.js';
import { PULSAR_CLIENT } from '../../platform/messaging/pulsar.module.js';
import { PulsarTailReader } from '../../platform/messaging/pulsar-tail-reader.js';
import { pulsarTopic } from '../../platform/messaging/pulsar-topic.js';
import type { Principal } from '../../shared/auth/principal.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/app-config.js';
import { DeviceFacade, DeviceModule } from '../device/index.js';
import { DEVICE_ACCESS, LIVE_FEED, type DeviceAccess } from './application/ports.js';
import { WatchConnectivity } from './application/use-cases/watch-connectivity.js';
import { WatchDeviceTelemetry } from './application/use-cases/watch-device-telemetry.js';
import { connectivityRelay, telemetryRelay } from './infrastructure/live-event-handlers.js';
import { PubSubLiveFeed } from './infrastructure/pubsub-live-feed.js';
import { RealtimeResolver } from './presentation/graphql/realtime.resolver.js';

/** DI tokens of the Pulsar readers that feed this instance's subscribers. */
export const TELEMETRY_TAIL = Symbol('TelemetryTail');
export const CONNECTIVITY_TAIL = Symbol('ConnectivityTail');

const tail = (token: symbol, topic: string, relay: (feed: PubSubLiveFeed) => MessageHandler) => ({
  provide: token,
  inject: [PULSAR_CLIENT, APP_CONFIG, PubSubLiveFeed],
  useFactory: (client: Pulsar.Client, config: AppConfig, feed: PubSubLiveFeed) =>
    new PulsarTailReader(client, pulsarTopic(config.pulsar.namespace, topic), relay(feed)),
});

/**
 * Realtime: GraphQL subscriptions for live readings and connectivity changes.
 * Every instance reads the event topics itself (Pulsar readers, no shared
 * subscription), so a client gets its events whichever instance it is on.
 * Best effort by design: history is served by the telemetry and device modules.
 */
@Module({
  imports: [DeviceModule],
  providers: [
    provideClass(WatchDeviceTelemetry, [DEVICE_ACCESS, LIVE_FEED]),
    provideClass(WatchConnectivity, [DEVICE_ACCESS, LIVE_FEED]),
    provideClass(PubSubLiveFeed, [GraphqlPubSub]),
    { provide: LIVE_FEED, useExisting: PubSubLiveFeed },
    {
      provide: DEVICE_ACCESS,
      inject: [DeviceFacade],
      useFactory: (devices: DeviceFacade): DeviceAccess => ({
        canView: (actor: Principal, deviceId: string) => devices.canView(actor, deviceId),
      }),
    },
    tail(TELEMETRY_TAIL, TELEMETRY_RAW_V1, telemetryRelay),
    tail(CONNECTIVITY_TAIL, DEVICE_CONNECTIVITY_CHANGED_V1, connectivityRelay),
    RealtimeResolver,
  ],
})
export class RealtimeModule {}
