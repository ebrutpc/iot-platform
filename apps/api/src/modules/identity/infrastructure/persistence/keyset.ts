import type { CursorPosition } from '../../../../shared/pagination/page.js';

/** Prisma filter/ordering for (createdAt, id) keyset pagination (see shared/pagination). */
export function afterCursor({ createdAt, id }: CursorPosition) {
  return { OR: [{ createdAt: { gt: createdAt } }, { createdAt, id: { gt: id } }] };
}

export const pageOrder = [{ createdAt: 'asc' as const }, { id: 'asc' as const }];
