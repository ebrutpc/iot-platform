import type { Prisma } from '../../database/generated/client.js';
import type { PrismaService } from '../../database/prisma.service.js';
import type { OutgoingEvent, PulsarPublisher } from '../pulsar-publisher.js';

/**
 * Transactional Outbox, generic part. A module that must not lose an event
 * (state saved but event lost, or the reverse) writes the event into its own
 * outbox table in the same transaction as the state change; the relay then
 * forwards rows to Pulsar in insertion order and deletes them.
 *
 * Delivery is at-least-once (a crash between publish and delete republishes),
 * so consumers stay idempotent by eventId or natural key.
 */
export interface OutboxMessage extends OutgoingEvent {
  readonly topic: string;
}

/** The table each module creates in its own schema (kept in its migration). */
export const OUTBOX_TABLE_DDL = (table: string) => `
  CREATE TABLE IF NOT EXISTS ${checkedTable(table)} (
    seq        bigserial      PRIMARY KEY,
    topic      text           NOT NULL,
    key        text           NOT NULL,
    event      jsonb          NOT NULL,
    event_time timestamptz(3) NOT NULL
  )`;

/** Appends messages inside the caller's transaction. */
export async function appendToOutbox(
  tx: Prisma.TransactionClient,
  table: string,
  messages: readonly OutboxMessage[],
): Promise<void> {
  const sql = `INSERT INTO ${checkedTable(table)} (topic, key, event, event_time) VALUES ($1, $2, $3::jsonb, $4)`;
  for (const m of messages) {
    await tx.$executeRawUnsafe(sql, m.topic, m.key, JSON.stringify(m.event), m.eventTime);
  }
}

interface OutboxRow {
  seq: bigint;
  topic: string;
  key: string;
  event: { eventId: string };
  event_time: Date;
}

export class OutboxRelay {
  private readonly table: string;

  constructor(
    private readonly prisma: PrismaService,
    table: string,
    private readonly publisher: Pick<PulsarPublisher, 'publish'>,
    private readonly batchSize = 100,
  ) {
    this.table = checkedTable(table);
  }

  /** Relays batch after batch until the outbox is empty (or another relay holds it). */
  async drain(): Promise<number> {
    let total = 0;
    for (;;) {
      const relayed = await this.relay();
      total += relayed;
      if (relayed < this.batchSize) return total;
    }
  }

  /**
   * Forwards one batch; returns how many messages were published. Stops at
   * the first failure (deleting what was already published, then rethrowing),
   * so a later message never overtakes an earlier one.
   *
   * Only one relay per table works at a time (transaction-scoped advisory
   * lock); others return 0 at once. Two relays on separate batches could
   * publish them out of order, which is why this is not FOR UPDATE SKIP LOCKED.
   */
  async relay(): Promise<number> {
    const { published, failure } = await this.prisma.$transaction(
      async (tx) => {
        const [{ locked }] = await tx.$queryRawUnsafe<[{ locked: boolean }]>(
          'SELECT pg_try_advisory_xact_lock(hashtext($1)) AS locked',
          this.table,
        );
        if (!locked) return { published: 0, failure: null };

        const rows = await tx.$queryRawUnsafe<OutboxRow[]>(
          `SELECT seq, topic, key, event, event_time FROM ${this.table} ORDER BY seq LIMIT $1`,
          this.batchSize,
        );
        let published = 0;
        let lastPublished: bigint | null = null;
        let failure: Error | null = null;
        for (const row of rows) {
          try {
            await this.publisher.publish(row.topic, {
              key: row.key,
              event: row.event,
              eventTime: row.event_time,
            });
            lastPublished = row.seq;
            published++;
          } catch (error) {
            failure = error instanceof Error ? error : new Error(String(error));
            break;
          }
        }
        if (lastPublished !== null) {
          await tx.$executeRawUnsafe(`DELETE FROM ${this.table} WHERE seq <= $1`, lastPublished);
        }
        // Returned, not thrown: throwing would roll back the DELETE as well.
        return { published, failure };
      },
      { timeout: 60_000 },
    );
    if (failure) throw failure;
    return published;
  }
}

function checkedTable(table: string): string {
  if (!/^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$/.test(table)) {
    throw new Error(`Outbox table must be "schema.table", got "${table}"`);
  }
  return table;
}
