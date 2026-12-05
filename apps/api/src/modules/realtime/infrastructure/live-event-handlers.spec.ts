import { randomUUID } from 'node:crypto';
import type Pulsar from 'pulsar-client';
import { GraphqlPubSub } from '../../../platform/graphql/pubsub.js';
import { connectivityRelay, telemetryRelay } from './live-event-handlers.js';
import { PubSubLiveFeed } from './pubsub-live-feed.js';

const message = (body: unknown) =>
  ({ getData: () => Buffer.from(JSON.stringify(body)) }) as Pulsar.Message;

const reading = {
  eventId: randomUUID(),
  tenantId: 'tenant-a',
  deviceId: 'device-1',
  sensorId: 'sensor-1',
  measuredAt: '2026-12-05T10:00:00.000Z',
  receivedAt: '2026-12-05T10:00:01.000Z',
  temperature: 4.2,
  humidity: 61,
};

const change = {
  eventId: randomUUID(),
  tenantId: 'tenant-a',
  deviceId: 'device-1',
  status: 'ONLINE',
  previousStatus: 'OFFLINE',
  reason: 'HEARTBEAT',
  changedAt: '2026-12-05T10:00:00.000Z',
  lastSeenAt: '2026-12-05T10:00:00.000Z',
};

async function listening<T>(stream: AsyncIterator<T>) {
  const first = stream.next();
  await new Promise((resolve) => setImmediate(resolve));
  return { first };
}

describe('live event relays (Pulsar → this instance’s subscribers)', () => {
  it('relays a telemetry.raw.v1 reading to the live feed', async () => {
    const feed = new PubSubLiveFeed(new GraphqlPubSub());
    const { first } = await listening(feed.telemetry());

    await telemetryRelay(feed)(message(reading));

    expect((await first).value).toEqual(reading);
  });

  it('relays a device.connectivity-changed.v1 change to the live feed', async () => {
    const feed = new PubSubLiveFeed(new GraphqlPubSub());
    const { first } = await listening(feed.connectivity());

    await connectivityRelay(feed)(message(change));

    expect((await first).value).toEqual(change);
  });

  it('rejects a message that breaks its contract (the reader logs and skips it)', async () => {
    const feed = new PubSubLiveFeed(new GraphqlPubSub());

    await expect(telemetryRelay(feed)(message({ ...reading, temperature: 'hot' }))).rejects.toThrow(
      /telemetry.raw.v1/,
    );
    await expect(connectivityRelay(feed)(message({ ...change, status: '?' }))).rejects.toThrow(
      /device.connectivity-changed.v1/,
    );
  });
});
