import type { InboundMessage } from '../../application/ports.js';
import type { IngestionOutcome } from '../../application/support/ingestion-outcome.js';
import { DeviceMessageRouter } from './device-message-router.js';

function recorder(name: string, calls: string[]) {
  return {
    execute: (message: InboundMessage): Promise<IngestionOutcome> => {
      calls.push(`${name} ${message.topic}`);
      return Promise.resolve({ status: 'accepted', eventId: name });
    },
  };
}

describe('DeviceMessageRouter', () => {
  it('sends readings to telemetry ingestion and signs of life to presence ingestion', async () => {
    const calls: string[] = [];
    const router = new DeviceMessageRouter(
      recorder('telemetry', calls),
      recorder('presence', calls),
    );
    const payload = new Uint8Array();

    await router.execute({ topic: 't/a/d/s1/telemetry', payload });
    await router.execute({ topic: 't/a/d/s1/heartbeat', payload });
    await router.execute({ topic: 't/a/d/s1/status', payload });

    expect(calls).toEqual([
      'telemetry t/a/d/s1/telemetry',
      'presence t/a/d/s1/heartbeat',
      'presence t/a/d/s1/status',
    ]);
  });
});
