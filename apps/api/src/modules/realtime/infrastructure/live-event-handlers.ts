import type Pulsar from 'pulsar-client';
import { z } from 'zod';
import {
  DEVICE_CONNECTIVITY_CHANGED_V1,
  DeviceConnectivityChangedV1,
} from '../../../contracts/device.v1.js';
import { TELEMETRY_RAW_V1, TelemetryReceivedV1 } from '../../../contracts/telemetry.v1.js';
import type { MessageHandler } from '../../../platform/messaging/pulsar-consumer.js';
import type { PubSubLiveFeed } from './pubsub-live-feed.js';

function parse<T>(schema: z.ZodType<T>, topic: string, message: Pulsar.Message): T {
  const parsed = schema.safeParse(JSON.parse(message.getData().toString()));
  if (!parsed.success)
    throw new Error(`Invalid ${topic} message: ${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

/** telemetry.raw.v1 → subscribers of this instance. */
export function telemetryRelay(feed: PubSubLiveFeed): MessageHandler {
  return async (message) => {
    await feed.publishTelemetry(parse(TelemetryReceivedV1, TELEMETRY_RAW_V1, message));
  };
}

/** device.connectivity-changed.v1 → subscribers of this instance. */
export function connectivityRelay(feed: PubSubLiveFeed): MessageHandler {
  return async (message) => {
    await feed.publishConnectivity(
      parse(DeviceConnectivityChangedV1, DEVICE_CONNECTIVITY_CHANGED_V1, message),
    );
  };
}
