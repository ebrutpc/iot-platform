import type Pulsar from 'pulsar-client';
import { z } from 'zod';
import { DevicePresenceV1 } from '../../../../contracts/device.v1.js';
import type { MessageHandler } from '../../../../platform/messaging/pulsar-consumer.js';
import type { RecordPresence } from '../../application/use-cases/record-presence.js';

/**
 * Handles one device.presence.v1 message. Throwing makes the consumer nack it:
 * a concurrency conflict is retried on redelivery, a malformed message ends
 * up in the dead letter topic.
 */
export function presenceEventHandler(recordPresence: RecordPresence): MessageHandler {
  return async (message: Pulsar.Message) => {
    const parsed = DevicePresenceV1.safeParse(JSON.parse(message.getData().toString()));
    if (!parsed.success) {
      throw new Error(`Invalid device.presence.v1 message: ${z.prettifyError(parsed.error)}`);
    }
    await recordPresence.execute(parsed.data);
  };
}
