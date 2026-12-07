import { randomUUID } from 'node:crypto';
import type Pulsar from 'pulsar-client';
import { inject } from 'vitest';
import { context, trace } from '@opentelemetry/api';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace';
import { listen, testPulsarClient } from '../../../test/support/pulsar.js';
import { metricsRegistry } from '../observability/metrics.js';
import { setupTracing, type Tracing } from '../observability/tracing.js';
import { PulsarConsumer, type PulsarConsumerOptions } from './pulsar-consumer.js';

describe('PulsarConsumer (real Pulsar)', () => {
  const pulsarUrl = inject('pulsarUrl');
  let client: Pulsar.Client;
  let producer: Pulsar.Producer;
  let options: PulsarConsumerOptions;
  const running: PulsarConsumer[] = [];

  const send = (text: string) => producer.send({ data: Buffer.from(text), partitionKey: 'k' });

  function consumer(handler: (message: Pulsar.Message) => Promise<void>) {
    const instance = new PulsarConsumer(client, options, handler);
    running.push(instance);
    return instance;
  }

  const spans = new InMemorySpanExporter();
  let tracing: Tracing;

  beforeAll(() => {
    client = testPulsarClient(pulsarUrl);
    tracing = setupTracing({ serviceName: 'test', exporter: spans });
  });

  beforeEach(async () => {
    const topic = `persistent://public/default/consumer-test-${randomUUID()}`;
    options = {
      topic,
      subscription: 'test-writer',
      deadLetterTopic: `${topic}-dlq`,
      maxRedeliveries: 2,
      nackRedeliveryMs: 100,
    };
    producer = await client.createProducer({ topic, batchingEnabled: false });
  });

  afterEach(async () => {
    await Promise.all(running.splice(0).map((c) => c.stop()));
    await producer.close();
  });

  afterAll(async () => {
    await client.close();
    await tracing.shutdown();
  });

  it("continues the producer's trace (traceparent property) in a consumer span", async () => {
    const traceId = '4bf92f3577b34da6a3ce929d0e0e4736';
    let activeTraceId: string | undefined;
    await consumer(() => {
      activeTraceId = trace.getSpan(context.active())?.spanContext().traceId;
      return Promise.resolve();
    }).start();

    await producer.send({
      data: Buffer.from('traced'),
      properties: { traceparent: `00-${traceId}-00f067aa0ba902b7-01` },
    });

    await vi.waitFor(() => expect(activeTraceId).toBe(traceId));
    const span = spans.getFinishedSpans().find((s) => s.spanContext().traceId === traceId);
    expect(span).toMatchObject({
      name: expect.stringMatching(/^process consumer-test-/),
      attributes: { 'messaging.system': 'pulsar', 'messaging.consumer.group.name': 'test-writer' },
    });
  });

  it('counts handled messages per subscription and outcome', async () => {
    const counted = async (outcome: string) => {
      const metric = await metricsRegistry.getSingleMetric('iot_messages_processed_total')!.get();
      return (
        metric.values.find(
          (v) => v.labels.subscription === 'test-writer' && v.labels.outcome === outcome,
        )?.value ?? 0
      );
    };
    const [ackedBefore, nackedBefore] = [await counted('ack'), await counted('nack')];
    let calls = 0;
    await consumer(() =>
      ++calls === 1 ? Promise.reject(new Error('once')) : Promise.resolve(),
    ).start();

    await send('counted');

    await vi.waitFor(async () => expect(await counted('ack')).toBe(ackedBefore + 1));
    expect(await counted('nack')).toBe(nackedBefore + 1);
  });

  it('hands each message to the handler and acknowledges it', async () => {
    const seen: string[] = [];
    const first = consumer((m) => {
      seen.push(m.getData().toString());
      return Promise.resolve();
    });
    await first.start();

    await send('one');
    await send('two');
    await vi.waitFor(() => expect(seen).toEqual(['one', 'two']));
    await first.stop();

    // Acknowledged: the subscription has nothing left for a new consumer.
    const again: string[] = [];
    await consumer((m) => {
      again.push(m.getData().toString());
      return Promise.resolve();
    }).start();
    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect(again).toEqual([]);
  });

  it('redelivers a message whose handler failed (negative acknowledgement)', async () => {
    const attempts: number[] = [];
    await consumer((m) => {
      attempts.push(m.getRedeliveryCount());
      return attempts.length === 1 ? Promise.reject(new Error('db down')) : Promise.resolve();
    }).start();

    await send('flaky');

    await vi.waitFor(() => expect(attempts).toEqual([0, 1]));
  });

  it('moves a message that keeps failing to the dead letter topic', async () => {
    const dlq = await listen(client, options.deadLetterTopic);
    let attempts = 0;
    await consumer(() => {
      attempts++;
      return Promise.reject(new Error('poison'));
    }).start();

    await send('{"poison":true}');
    const dead = await dlq.next(() => true, 15_000);
    await dlq.close();

    expect(dead.body).toEqual({ poison: true });
    expect(attempts).toBeGreaterThanOrEqual(options.maxRedeliveries);
  });

  it('finishes the message in hand before it stops', async () => {
    let release!: () => void;
    const handled: string[] = [];
    const instance = consumer(async (m) => {
      await new Promise<void>((resolve) => (release = resolve));
      handled.push(m.getData().toString());
    });
    await instance.start();
    await send('slow');
    await vi.waitFor(() => expect(release).toBeDefined());

    const stopped = instance.stop();
    release();
    await stopped;

    expect(handled).toEqual(['slow']);
  });
});
