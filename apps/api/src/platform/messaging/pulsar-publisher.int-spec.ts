import { randomUUID } from 'node:crypto';
import Pulsar from 'pulsar-client';
import { inject } from 'vitest';
import { listen, testPulsarClient } from '../../../test/support/pulsar.js';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace';
import { setupTracing, withSpan, type Tracing } from '../observability/tracing.js';
import { PulsarPublisher } from './pulsar-publisher.js';

describe('PulsarPublisher (real Pulsar)', () => {
  const pulsarUrl = inject('pulsarUrl');
  let client: Pulsar.Client;
  let publisher: PulsarPublisher;

  const spans = new InMemorySpanExporter();
  let tracing: Tracing;

  beforeAll(() => {
    client = testPulsarClient(pulsarUrl);
    publisher = new PulsarPublisher(client, 'public/default');
    tracing = setupTracing({ serviceName: 'test', exporter: spans });
  });

  afterAll(async () => {
    await publisher.beforeApplicationShutdown();
    await client.close();
    await tracing.shutdown();
  });

  it('carries the trace it is published in (traceparent property, producer span)', async () => {
    const name = `publisher-trace-test-${randomUUID()}`;
    const consumer = await listen(client, `persistent://public/default/${name}`);
    const event = { eventId: randomUUID() };

    await withSpan('request', {}, () =>
      publisher.publish(name, { key: 'k', event, eventTime: new Date() }),
    );
    const { message } = await consumer.next((b) => b.eventId === event.eventId);
    await consumer.close();

    const request = spans.getFinishedSpans().find((s) => s.name === 'request')!;
    const publish = spans.getFinishedSpans().find((s) => s.name === `publish ${name}`)!;
    const traceparent = ({ ...message.getProperties() } as Record<string, string>).traceparent;
    expect(publish.parentSpanContext?.spanId).toBe(request.spanContext().spanId);
    expect(traceparent).toBe(
      `00-${request.spanContext().traceId}-${publish.spanContext().spanId}-01`,
    );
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
    expect({ ...message.getProperties() }).toMatchObject({
      eventId: event.eventId,
      eventType: name,
    });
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
