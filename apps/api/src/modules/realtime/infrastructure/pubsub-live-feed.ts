import type { DeviceConnectivityChangedV1 } from '../../../contracts/device.v1.js';
import type { TelemetryReceivedV1 } from '../../../contracts/telemetry.v1.js';
import type { GraphqlPubSub } from '../../../platform/graphql/pubsub.js';
import type { LiveFeed } from '../application/ports.js';

const TELEMETRY = 'realtime.telemetry';
const CONNECTIVITY = 'realtime.connectivity';

/** The live feed over the process-wide GraphQL PubSub. */
export class PubSubLiveFeed implements LiveFeed {
  constructor(private readonly pubSub: GraphqlPubSub) {}

  telemetry(): AsyncIterator<TelemetryReceivedV1> {
    return this.pubSub.asyncIterableIterator<TelemetryReceivedV1>(TELEMETRY);
  }

  connectivity(): AsyncIterator<DeviceConnectivityChangedV1> {
    return this.pubSub.asyncIterableIterator<DeviceConnectivityChangedV1>(CONNECTIVITY);
  }

  publishTelemetry(event: TelemetryReceivedV1): Promise<void> {
    return this.pubSub.publish(TELEMETRY, event);
  }

  publishConnectivity(event: DeviceConnectivityChangedV1): Promise<void> {
    return this.pubSub.publish(CONNECTIVITY, event);
  }
}
