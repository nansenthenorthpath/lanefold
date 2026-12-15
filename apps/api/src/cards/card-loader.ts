import { dependencyCounts } from '../dependencies/dependency-counts';
import type { Tx } from '../prisma/transaction-runner';
import { toCardDto } from './card-mapper';
import type { CardDto } from './cards.dto';

export async function loadCardDto(tx: Tx, cardId: string): Promise<CardDto | null> {
  const card = await tx.card.findUnique({ where: { id: cardId }, include: { labels: { select: { labelId: true } } } });
  if (!card) return null;
  return toCardDto(card, (await dependencyCounts(tx, [cardId])).get(cardId));
}
