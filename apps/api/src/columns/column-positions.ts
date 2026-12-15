import { AppException } from '../common/errors/app-exception';
import { keyBetween, needsRebalance, spreadKeys } from '../ordering/fractional-index';
import { Tx } from '../prisma/transaction-runner';

export async function columnPositionAfter(
  tx: Tx,
  boardId: string,
  afterId: string | null | undefined,
  movingId?: string,
): Promise<string> {
  const siblings = { boardId, ...(movingId ? { id: { not: movingId } } : {}) };

  let lower: string | null = null;
  if (afterId !== undefined && afterId !== null) {
    const after = await tx.column.findFirst({ where: { id: afterId, boardId }, select: { position: true } });
    if (!after)
      throw new AppException(422, 'REFERENCE_INVALID', 'The column to place this one after is not on this board');
    lower = after.position;
  } else if (afterId === undefined) {
    const last = await tx.column.findFirst({
      where: siblings,
      orderBy: { position: 'desc' },
      select: { position: true },
    });
    lower = last?.position ?? null;
  }

  const next = await tx.column.findFirst({
    where: { ...siblings, ...(lower === null ? {} : { position: { gt: lower } }) },
    orderBy: { position: 'asc' },
    select: { position: true },
  });
  const key = keyBetween(lower, afterId === undefined ? null : (next?.position ?? null));
  if (!needsRebalance(key)) return key;

  const ordered = await tx.column.findMany({
    where: siblings,
    orderBy: { position: 'asc' },
    select: { id: true, position: true },
  });
  const slot = lower === null ? 0 : ordered.filter((column) => column.position <= lower).length;
  return respread(tx, ordered, slot);
}

async function respread(tx: Tx, ordered: { id: string }[], slot: number): Promise<string> {
  const keys = spreadKeys(ordered.length + 1);
  for (const column of ordered) {
    await tx.column.update({ where: { id: column.id }, data: { position: column.id } });
  }
  for (const [index, column] of ordered.entries()) {
    await tx.column.update({ where: { id: column.id }, data: { position: keys[index < slot ? index : index + 1] } });
  }
  return keys[slot] ?? '';
}
