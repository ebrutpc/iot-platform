import type { DevicePresenceV1 } from '../../../../contracts/device.v1.js';
import type {
  TelemetryReceivedV1,
  TelemetryRejectedV1,
} from '../../../../contracts/telemetry.v1.js';
import type { OutgoingEvent } from '../../../../platform/messaging/pulsar-publisher.js';
import { PulsarIngestionPublisher } from './pulsar-ingestion-publisher.js';

function setup() {
  const sent: { topic: string; message: OutgoingEvent }[] = [];
  const pulsar = {
    publish: (topic: string, message: OutgoingEvent) => {
      sent.push({ topic, message });
      return Promise.resolve();
    },
  };
  return { sent, publisher: new PulsarIngestionPublisher(pulsar) };
}

describe('PulsarIngestionPublisher', () => {
  it('publishes readings to telemetry.raw.v1, keyed by sensor, at the measurement time', async () => {
    const { sent, publisher } = setup();
    const event = {
      eventId: 'e-1',
      sensorId: 'temp_sensor_01',
      measuredAt: '2026-12-05T09:59:00.000Z',
    } as TelemetryReceivedV1;

    await publisher.publishReceived(event);

    expect(sent).toEqual([
      {
        topic: 'telemetry.raw.v1',
        message: { key: 'temp_sensor_01', event, eventTime: new Date(event.measuredAt) },
      },
    ]);
  });

  it('publishes refused messages to telemetry.invalid.v1, keyed by MQTT topic', async () => {
    const { sent, publisher } = setup();
    const event = {
      eventId: 'e-2',
      topic: 't/x/d/ghost/telemetry',
      receivedAt: '2026-12-05T10:00:00.000Z',
    } as TelemetryRejectedV1;

    await publisher.publishRejected(event);

    expect(sent[0]).toMatchObject({
      topic: 'telemetry.invalid.v1',
      message: { key: event.topic, eventTime: new Date(event.receivedAt) },
    });
  });

  it('publishes presence to device.presence.v1, keyed by sensor like the readings', async () => {
    const { sent, publisher } = setup();
    const event = {
      eventId: 'e-3',
      sensorId: 'temp_sensor_01',
      observedAt: '2026-12-05T10:00:00.000Z',
    } as DevicePresenceV1;

    await publisher.publishPresence(event);

    expect(sent[0]).toMatchObject({
      topic: 'device.presence.v1',
      message: { key: 'temp_sensor_01', eventTime: new Date(event.observedAt) },
    });
  });
});
