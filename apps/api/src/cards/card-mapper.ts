import { Card, CardLabel } from '@prisma/client';
import { NO_DEPENDENCIES, type DependencyCounts } from '../dependencies/dependency-counts';
import { CardDto } from './cards.dto';

export type CardWithLabels = Card & { labels: Pick<CardLabel, 'labelId'>[] };

export function toCardDto(card: CardWithLabels, counts: DependencyCounts = NO_DEPENDENCIES): CardDto {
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
    checklistTotal: card.checklistTotal,
    checklistDone: card.checklistDone,
    openBlockers: counts.openBlockers,
    blocks: counts.blocks,
  };
}
