import { inject } from 'vitest';
import { PrismaService } from '../../database/prisma.service.js';
import type { OutgoingEvent } from '../pulsar-publisher.js';
import { appendToOutbox, OUTBOX_TABLE_DDL, OutboxRelay, type OutboxMessage } from './outbox.js';

const TABLE = 'public.outbox_test';
const prisma = new PrismaService(inject('databaseUrl'));

class RecordingPublisher {
  readonly published: { topic: string; key: string; eventId: string }[] = [];
  failOn?: string;

  async publish(topic: string, { key, event }: OutgoingEvent): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 1));
    if (event.eventId === this.failOn) throw new Error('broker unavailable');
    this.published.push({ topic, key, eventId: event.eventId });
  }
}

const message = (n: number): OutboxMessage => ({
  topic: 'test.happened.v1',
  key: `key-${n % 2}`,
  event: { eventId: `event-${n}` },
  eventTime: new Date(Date.UTC(2026, 11, 5, 10, 0, n)),
});

async function append(...messages: OutboxMessage[]) {
  await prisma.$transaction((tx) => appendToOutbox(tx, TABLE, messages));
}

const remaining = async () =>
  (
    await prisma.$queryRawUnsafe<{ count: number }[]>(`SELECT count(*)::int AS count FROM ${TABLE}`)
  )[0]!.count;

beforeAll(async () => {
  await prisma.$executeRawUnsafe(OUTBOX_TABLE_DDL(TABLE));
});

beforeEach(async () => {
  await prisma.$executeRawUnsafe(`TRUNCATE ${TABLE}`);
});

afterAll(async () => {
  await prisma.$executeRawUnsafe(`DROP TABLE ${TABLE}`);
  await prisma.$disconnect();
});

describe('Transactional outbox (real PostgreSQL)', () => {
  it('appends nothing when the surrounding transaction rolls back', async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        await appendToOutbox(tx, TABLE, [message(1)]);
        throw new Error('state change failed');
      }),
    ).rejects.toThrow('state change failed');

    expect(await remaining()).toBe(0);
  });

  it('publishes messages in the order they were appended, then removes them', async () => {
    const publisher = new RecordingPublisher();
    await append(message(1), message(2));
    await append(message(3));

    const relayed = await new OutboxRelay(prisma, TABLE, publisher).relay();

    expect(relayed).toBe(3);
    expect(publisher.published).toEqual([
      { topic: 'test.happened.v1', key: 'key-1', eventId: 'event-1' },
      { topic: 'test.happened.v1', key: 'key-0', eventId: 'event-2' },
      { topic: 'test.happened.v1', key: 'key-1', eventId: 'event-3' },
    ]);
    expect(await remaining()).toBe(0);
  });

  it('stops at a failed publish and keeps it, and what follows, for the next run', async () => {
    const publisher = new RecordingPublisher();
    const relay = new OutboxRelay(prisma, TABLE, publisher);
    await append(message(1), message(2), message(3));
    publisher.failOn = 'event-2';

    await expect(relay.relay()).rejects.toThrow('broker unavailable');
    expect(await remaining()).toBe(2);

    publisher.failOn = undefined;
    await relay.relay();
    expect(publisher.published.map((p) => p.eventId)).toEqual(['event-1', 'event-2', 'event-3']);
  });

  it('lets one relay at a time publish, so concurrent instances keep the order and never duplicate', async () => {
    const publisher = new RecordingPublisher();
    await append(...Array.from({ length: 20 }, (_, i) => message(i)));

    const relays = Array.from({ length: 4 }, () => new OutboxRelay(prisma, TABLE, publisher, 5));
    for (let round = 0; round < 10; round++) {
      await Promise.all(relays.map((r) => r.relay()));
    }

    expect(publisher.published.map((p) => p.eventId)).toEqual(
      Array.from({ length: 20 }, (_, i) => `event-${i}`),
    );
  });

  it('drains the whole outbox batch by batch', async () => {
    const publisher = new RecordingPublisher();
    await append(...Array.from({ length: 12 }, (_, i) => message(i)));

    const relayed = await new OutboxRelay(prisma, TABLE, publisher, 5).drain();

    expect(relayed).toBe(12);
    expect(await remaining()).toBe(0);
  });

  it('refuses a table name that is not schema.table', () => {
    expect(() => new OutboxRelay(prisma, `x; DROP TABLE y`, new RecordingPublisher())).toThrow();
  });
});
