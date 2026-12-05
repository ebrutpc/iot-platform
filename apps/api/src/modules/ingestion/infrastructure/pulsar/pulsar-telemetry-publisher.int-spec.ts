import { randomUUID } from 'node:crypto';
import Pulsar from 'pulsar-client';
import { inject } from 'vitest';
import type {
  TelemetryReceivedV1,
  TelemetryRejectedV1,
} from '../../../../contracts/telemetry.v1.js';
import { listen, testPulsarClient } from '../../../../../test/support/pulsar.js';
import { PulsarTelemetryPublisher } from './pulsar-telemetry-publisher.js';

const NAMESPACE = 'public/default';

function receivedEvent(): TelemetryReceivedV1 {
  return {
    eventId: randomUUID(),
    tenantId: 'tenant-1',
    deviceId: 'device-1',
    sensorId: 'temp_sensor_01',
    measuredAt: '2026-12-05T09:59:00.000Z',
    receivedAt: '2026-12-05T10:00:00.000Z',
    temperature: 25.4,
    humidity: 55.2,
  };
}

describe('PulsarTelemetryPublisher (real Pulsar)', () => {
  const pulsarUrl = inject('pulsarUrl');
  let client: Pulsar.Client;
  let publisher: PulsarTelemetryPublisher;

  beforeAll(() => {
    client = testPulsarClient(pulsarUrl);
    publisher = new PulsarTelemetryPublisher(client, NAMESPACE);
  });

  afterAll(async () => {
    await publisher.beforeApplicationShutdown();
    await client.close();
  });

  it('publishes readings to telemetry.raw.v1, keyed by sensor id for per-device ordering', async () => {
    const consumer = await listen(client, 'persistent://public/default/telemetry.raw.v1');
    const event = receivedEvent();

    await publisher.publishReceived(event);
    const { body, message } = await consumer.next((b) => b.eventId === event.eventId);
    await consumer.close();

    expect(body).toEqual(event);
    expect(message.getPartitionKey()).toBe('temp_sensor_01');
    expect(message.getEventTimestamp()).toBe(Date.parse(event.measuredAt));
    // The native binding returns properties as an array object with named keys.
    expect({ ...message.getProperties() }).toEqual({
      eventId: event.eventId,
      eventType: 'telemetry.raw.v1',
    });
  });

  it('publishes rejected messages to telemetry.invalid.v1', async () => {
    const consumer = await listen(client, 'persistent://public/default/telemetry.invalid.v1');
    const event: TelemetryRejectedV1 = {
      eventId: randomUUID(),
      receivedAt: '2026-12-05T10:00:00.000Z',
      topic: 't/tenant-1/d/temp_sensor_01/telemetry',
      tenantId: 'tenant-1',
      deviceId: 'device-1',
      reason: 'MALFORMED_JSON',
      detail: 'payload is not valid JSON',
      payload: '{"sensor_id": ',
    };

    await publisher.publishRejected(event);
    const { body, message } = await consumer.next((b) => b.eventId === event.eventId);
    await consumer.close();

    expect(body).toEqual(event);
    expect(message.getPartitionKey()).toBe(event.topic);
  });

  it('fails instead of hanging when Pulsar is unreachable, and tries again on the next call', async () => {
    const unreachable = new Pulsar.Client({
      serviceUrl: 'pulsar://127.0.0.1:1',
      operationTimeoutSeconds: 1,
      connectionTimeoutMs: 500,
      log: () => {},
    });
    const failing = new PulsarTelemetryPublisher(unreachable, NAMESPACE);

    await expect(failing.publishReceived(receivedEvent())).rejects.toThrow();
    await expect(failing.publishReceived(receivedEvent())).rejects.toThrow();

    await failing.beforeApplicationShutdown();
    await unreachable.close();
  });
});
