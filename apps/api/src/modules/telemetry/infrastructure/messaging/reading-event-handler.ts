import type Pulsar from 'pulsar-client';
import { z } from 'zod';
import { TelemetryReceivedV1 } from '../../../../contracts/telemetry.v1.js';
import type { MessageHandler } from '../../../../platform/messaging/pulsar-consumer.js';
import type { RecordReading } from '../../application/use-cases/record-reading.js';

/**
 * Handles one telemetry.raw.v1 message: validates it against the contract and
 * stores the reading. Throwing makes the consumer nack the message; one that
 * can never be handled ends up in the dead letter topic.
 */
export function readingEventHandler(recordReading: RecordReading): MessageHandler {
  return async (message: Pulsar.Message) => {
    const parsed = TelemetryReceivedV1.safeParse(JSON.parse(message.getData().toString()));
    if (!parsed.success) {
      throw new Error(`Invalid telemetry.raw.v1 message: ${z.prettifyError(parsed.error)}`);
    }
    await recordReading.execute(parsed.data);
  };
}
