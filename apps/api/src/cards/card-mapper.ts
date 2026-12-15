import { Card, CardLabel } from '@prisma/client';
import { CardDto } from './cards.dto';

export type CardWithLabels = Card & { labels: Pick<CardLabel, 'labelId'>[] };

export function toCardDto(card: CardWithLabels): CardDto {
  return {
    id: card.id,
    boardId: card.boardId,
    columnId: card.columnId,
    title: card.title,
    description: card.description,
    position: card.position,
    assigneeId: card.assigneeId,
    priority: card.priority,
    deadline: card.deadline?.toISOString() ?? null,
    labelIds: card.labels.map((link) => link.labelId).sort(),
    custom: card.custom as Record<string, unknown>,
    version: card.version,
    archivedAt: card.archivedAt?.toISOString() ?? null,
    createdAt: card.createdAt.toISOString(),
    updatedAt: card.updatedAt.toISOString(),
  };
}
