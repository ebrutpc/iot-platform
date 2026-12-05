import { randomUUID } from 'node:crypto';
import Pulsar from 'pulsar-client';
import { inject } from 'vitest';
import { listen, testPulsarClient } from '../../../test/support/pulsar.js';
import { PulsarPublisher } from './pulsar-publisher.js';

describe('PulsarPublisher (real Pulsar)', () => {
  const pulsarUrl = inject('pulsarUrl');
  let client: Pulsar.Client;
  let publisher: PulsarPublisher;

  beforeAll(() => {
    client = testPulsarClient(pulsarUrl);
    publisher = new PulsarPublisher(client, 'public/default');
  });

  afterAll(async () => {
    await publisher.beforeApplicationShutdown();
    await client.close();
  });

  it('publishes an event as JSON with its key, event time, id and type', async () => {
    const name = `publisher-test-${randomUUID()}`;
    const consumer = await listen(client, `persistent://public/default/${name}`);
    const event = { eventId: randomUUID(), value: 42 };

    await publisher.publish(name, {
      key: 'temp_sensor_01',
      event,
      eventTime: new Date('2026-12-05T09:59:00Z'),
    });
    const { body, message } = await consumer.next((b) => b.eventId === event.eventId);
    await consumer.close();

    expect(body).toEqual(event);
    expect(message.getPartitionKey()).toBe('temp_sensor_01');
    expect(message.getEventTimestamp()).toBe(Date.parse('2026-12-05T09:59:00Z'));
    // The native binding returns properties as an array object with named keys.
    expect({ ...message.getProperties() }).toEqual({ eventId: event.eventId, eventType: name });
  });

  it('fails instead of hanging when Pulsar is unreachable, and tries again on the next call', async () => {
    const unreachable = new Pulsar.Client({
      serviceUrl: 'pulsar://127.0.0.1:1',
      operationTimeoutSeconds: 1,
      connectionTimeoutMs: 500,
      log: () => {},
    });
    const failing = new PulsarPublisher(unreachable, 'public/default');
    const message = { key: 'k', event: { eventId: randomUUID() }, eventTime: new Date() };

    await expect(failing.publish('any-topic', message)).rejects.toThrow();
    await expect(failing.publish('any-topic', message)).rejects.toThrow();

    await failing.beforeApplicationShutdown();
    await unreachable.close();
  });
});
