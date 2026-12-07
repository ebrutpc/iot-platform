import { ValidationError } from '../errors/domain-error.js';

/**
 * Cursor (keyset) pagination. Lists are ordered by (createdAt, id); the cursor
 * encodes the last item's position, so pages stay stable while rows are added
 * and the database can use an index instead of OFFSET.
 */
export interface PageRequest {
  first: number;
  after?: string | null;
}

export interface Page<T> {
  items: T[];
  endCursor: string | null;
  hasNextPage: boolean;
}

export interface CursorPosition {
  createdAt: Date;
  id: string;
}

export const MAX_PAGE_SIZE = 100;

export function encodeCursor({ createdAt, id }: CursorPosition): string {
  return Buffer.from(JSON.stringify([createdAt.toISOString(), id])).toString('base64url');
}

export function decodeCursor(cursor: string): CursorPosition {
  try {
    const [createdAt, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString()) as unknown[];
    const date = new Date(String(createdAt));
    if (typeof id !== 'string' || Number.isNaN(date.getTime())) throw new Error('shape');
    return { createdAt: date, id };
  } catch {
    throw new ValidationError('Invalid cursor');
  }
}

export function assertPageSize(first: number): void {
  if (!Number.isInteger(first) || first < 1 || first > MAX_PAGE_SIZE) {
    throw new ValidationError(`first must be between 1 and ${MAX_PAGE_SIZE}`);
  }
}

/** Builds a page from up to `first + 1` rows (the extra row only signals that more exist). */
export function toPage<T extends CursorPosition>(rows: T[], first: number): Page<T> {
  return toPageBy(rows, first, (row) => row);
}

/** Like toPage, for rows whose position is not (createdAt, id), e.g. (occurredAt, id). */
export function toPageBy<T>(
  rows: T[],
  first: number,
  position: (row: T) => CursorPosition,
): Page<T> {
  const items = rows.slice(0, first);
  const last = items.at(-1);
  return {
    items,
    endCursor: last ? encodeCursor(position(last)) : null,
    hasNextPage: rows.length > first,
  };
}

/** True if `item` comes after `cursor` in (createdAt, id) order. */
export function isAfter(item: CursorPosition, cursor: CursorPosition): boolean {
  const diff = item.createdAt.getTime() - cursor.createdAt.getTime();
  return diff > 0 || (diff === 0 && item.id > cursor.id);
}

export function byPosition(a: CursorPosition, b: CursorPosition): number {
  return a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
