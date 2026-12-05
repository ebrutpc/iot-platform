import { randomUUID } from 'node:crypto';
import type Pulsar from 'pulsar-client';
import { inject } from 'vitest';
import { testPulsarClient } from '../../../test/support/pulsar.js';
import { PulsarTailReader } from './pulsar-tail-reader.js';

describe('PulsarTailReader (real Pulsar)', () => {
  const pulsarUrl = inject('pulsarUrl');
  let client: Pulsar.Client;
  let producer: Pulsar.Producer;
  let topic: string;
  const send = (text: string) => producer.send({ data: Buffer.from(text) });

  beforeAll(() => {
    client = testPulsarClient(pulsarUrl);
  });

  afterAll(async () => {
    await client.close();
  });

  beforeEach(async () => {
    topic = `persistent://public/default/tail-test-${randomUUID()}`;
    producer = await client.createProducer({ topic, batchingEnabled: false });
  });

  afterEach(async () => {
    await producer.close();
  });

  const reader = (handler: (text: string) => Promise<void>) =>
    new PulsarTailReader(client, topic, (m) => handler(m.getData().toString()));

  it('delivers only messages published after it started, to every instance', async () => {
    await send('before');
    const seenA: string[] = [];
    const seenB: string[] = [];
    const a = reader((t) => Promise.resolve(void seenA.push(t)));
    const b = reader((t) => Promise.resolve(void seenB.push(t)));
    await Promise.all([a.start(), b.start()]);

    await send('one');
    await send('two');

    await vi.waitFor(() => {
      expect(seenA).toEqual(['one', 'two']);
      expect(seenB).toEqual(['one', 'two']);
    });
    await Promise.all([a.stop(), b.stop()]);
  });

  it('skips a message its handler fails on and goes on with the next (best effort)', async () => {
    const seen: string[] = [];
    const tail = reader((t) =>
      t === 'bad' ? Promise.reject(new Error('cannot handle')) : Promise.resolve(void seen.push(t)),
    );
    await tail.start();

    await send('bad');
    await send('good');

    await vi.waitFor(() => expect(seen).toEqual(['good']));
    await tail.stop();
  });
});
