import { ValidationError } from '../errors/domain-error.js';
import { assertPageSize, decodeCursor, encodeCursor, isAfter, toPage, toPageBy } from './page.js';

const at = (iso: string, id: string) => ({ createdAt: new Date(iso), id });

describe('cursor pagination', () => {
  it('round-trips a cursor', () => {
    const position = at('2026-12-05T10:00:00.000Z', 'b');

    expect(decodeCursor(encodeCursor(position))).toEqual(position);
  });

  it.each(['%%%', Buffer.from('["not-a-date","x"]').toString('base64url'), ''])(
    'rejects malformed cursor %j',
    (cursor) => {
      expect(() => decodeCursor(cursor)).toThrow(ValidationError);
    },
  );

  it('orders by time, then id for ties', () => {
    const cursor = at('2026-12-05T10:00:00Z', 'b');

    expect(isAfter(at('2026-12-05T10:00:00Z', 'c'), cursor)).toBe(true);
    expect(isAfter(at('2026-12-05T10:00:00Z', 'a'), cursor)).toBe(false);
    expect(isAfter(at('2026-12-05T10:00:01Z', 'a'), cursor)).toBe(true);
  });

  it('builds a page from first + 1 rows', () => {
    const rows = [
      at('2026-01-01T00:00:00Z', 'a'),
      at('2026-01-02T00:00:00Z', 'b'),
      at('2026-01-03T00:00:00Z', 'c'),
    ];

    const page = toPage(rows, 2);

    expect(page.items.map((r) => r.id)).toEqual(['a', 'b']);
    expect(page.hasNextPage).toBe(true);
    expect(decodeCursor(page.endCursor!).id).toBe('b');
    expect(toPage([], 2)).toEqual({ items: [], endCursor: null, hasNextPage: false });
  });

  it.each([0, -1, 101, 1.5])('rejects page size %s', (first) => {
    expect(() => assertPageSize(first)).toThrow(ValidationError);
  });

  it('builds pages of rows positioned by other fields (toPageBy)', () => {
    const rows = [
      { occurredAt: new Date('2026-12-05T10:00:00Z'), id: 'b' },
      { occurredAt: new Date('2026-12-05T09:00:00Z'), id: 'a' },
    ];

    const page = toPageBy(rows, 1, (r) => ({ createdAt: r.occurredAt, id: r.id }));

    expect(page.items).toEqual([rows[0]]);
    expect(page.hasNextPage).toBe(true);
    expect(decodeCursor(page.endCursor!)).toEqual({ createdAt: rows[0]!.occurredAt, id: 'b' });
  });
});
