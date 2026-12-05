import type { InboundMessage } from '../../application/ports.js';
import type { IngestionOutcome } from '../../application/support/ingestion-outcome.js';

export interface MessageIngestion {
  execute(message: InboundMessage): Promise<IngestionOutcome>;
}

/** Picks the use case by the topic's channel: readings vs. signs of life (heartbeat, status). */
export class DeviceMessageRouter implements MessageIngestion {
  constructor(
    private readonly telemetry: MessageIngestion,
    private readonly presence: MessageIngestion,
  ) {}

  execute(message: InboundMessage): Promise<IngestionOutcome> {
    const handler = message.topic.endsWith('/telemetry') ? this.telemetry : this.presence;
    return handler.execute(message);
  }
}
