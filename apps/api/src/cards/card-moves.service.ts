import { Injectable } from '@nestjs/common';
import { AppException } from '../common/errors/app-exception';
import { keyBetween, needsRebalance, spreadKeys } from '../ordering/fractional-index';
import { Tx, TransactionRunner } from '../prisma/transaction-runner';
import { CardRelocated, retryWhileRelocated } from './card-relocated';
import { neighbourKeys } from './card-move';
import { automationSource } from '../automation/automation-context';
import { AutomationService } from '../automation/automation.service';
import { NotificationsService } from '../notifications/notifications.service';
import { dependencyCounts, openBlockers } from '../dependencies/dependency-counts';
import { toCardDto } from './card-mapper';
import { CardDto } from './cards.dto';
import { MoveCardDto } from './move-card.dto';

interface LockedColumn {
  id: string;
  card_count: number;
  wip_limit: number | null;
  is_done: boolean;
}

@Injectable()
export class CardMovesService {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly notifications: NotificationsService,
    private readonly automation: AutomationService,
  ) {}

  async move(cardId: string, actorId: string | null, dto: MoveCardDto, source?: string): Promise<CardDto> {
    if (dto.afterId === cardId)
      throw new AppException(400, 'VALIDATION_FAILED', 'A card cannot be placed after itself');
    return retryWhileRelocated(() => this.attempt(cardId, actorId, dto, source));
  }

  private attempt(cardId: string, actorId: string | null, dto: MoveCardDto, source?: string): Promise<CardDto> {
    return this.transactions.run(async (tx, events) => {
      const probe = await tx.card.findUnique({
        where: { id: cardId },
        select: { boardId: true, columnId: true, archivedAt: true },
      });
      if (!probe) throw new AppException(404, 'NOT_FOUND', 'The card was not found');
      if (probe.archivedAt || !probe.columnId) {
        throw new AppException(422, 'CARD_ARCHIVED', 'Restore the card before moving it');
      }

      const target = await tx.column.findFirst({
        where: { id: dto.columnId, boardId: probe.boardId },
        select: { id: true },
      });
      if (!target) throw new AppException(422, 'REFERENCE_INVALID', 'The column does not belong to this board');

      const sourceId = probe.columnId;
      const crossing = sourceId !== dto.columnId;
      const locked = await lockColumns(tx, [...new Set([sourceId, dto.columnId])]);
      await tx.$queryRaw`SELECT id FROM cards WHERE id = ${cardId}::uuid FOR UPDATE`;
      const card = await tx.card.findUnique({ where: { id: cardId } });
      if (!card) throw new AppException(404, 'NOT_FOUND', 'The card was not found');
      if (card.columnId !== sourceId || card.archivedAt) throw new CardRelocated();
      const targetColumn = locked.find((column) => column.id === dto.columnId);
      if (crossing && targetColumn?.is_done) {
        const open = await openBlockers(tx, cardId);
        if (open.length > 0) {
          throw new AppException(
            422,
            'BLOCKED_BY_OPEN_CARDS',
            'This card is blocked by cards that are not finished yet',
            { blockers: open },
          );
        }
      }
      if (crossing && targetColumn?.wip_limit != null && targetColumn.card_count >= targetColumn.wip_limit) {
        throw new AppException(409, 'WIP_LIMIT_REACHED', `This column allows at most ${targetColumn.wip_limit} cards`, {
          wipLimit: targetColumn.wip_limit,
        });
      }

      const siblings = await tx.card.findMany({
        where: { columnId: dto.columnId, archivedAt: null, id: { not: cardId } },
        orderBy: { position: 'asc' },
        select: { id: true, position: true },
      });
      let afterPosition: string | null | undefined;
      if (dto.afterId === undefined) afterPosition = undefined;
      else if (dto.afterId === null) afterPosition = null;
      else {
        const after = siblings.find((sibling) => sibling.id === dto.afterId);
        if (!after)
          throw new AppException(422, 'REFERENCE_INVALID', 'The card to place this one after is not in that column');
        afterPosition = after.position;
      }

      const { lower, upper } = neighbourKeys(
        siblings.map((sibling) => sibling.position),
        afterPosition,
      );
      let position = keyBetween(lower, upper);
      if (needsRebalance(position)) position = await respread(tx, siblings, lower);

      await tx.card.update({
        where: { id: cardId },
        data: { columnId: dto.columnId, position, updatedAt: new Date() },
      });
      await tx.cardActivity.create({
        data: {
          cardId,
          boardId: card.boardId,
          actorId,
          kind: 'moved',
          source: source ?? automationSource() ?? null,
          changes: crossing
            ? { columnId: { from: sourceId, to: dto.columnId } }
            : { position: { from: card.position, to: position } },
        },
      });
      const moved = await tx.card.findUniqueOrThrow({
        where: { id: cardId },
        include: { labels: { select: { labelId: true } } },
      });
      const result = toCardDto(moved, (await dependencyCounts(tx, [cardId])).get(cardId));
      const sourceColumn = locked.find((column) => column.id === sourceId);
      if (crossing && sourceColumn?.is_done !== targetColumn?.is_done) {
        const dependents = await tx.cardDependency.findMany({
          where: { blockerId: cardId },
          select: { blockedId: true },
        });
        if (dependents.length > 0) {
          events.emit({
            type: 'dependencies.changed',
            boardId: card.boardId,
            data: { cardIds: dependents.map((dependent) => dependent.blockedId) },
          });
        }
      }
      events.emit({ type: 'card.moved', boardId: card.boardId, data: { card: result, fromColumnId: sourceId } });
      if (crossing) {
        await this.automation.collect(tx, events, {
          boardId: card.boardId,
          cardId,
          cardTitle: card.title,
          event: { type: 'card.moved', columnId: dto.columnId },
        });
      }
      if (crossing && card.assigneeId) {
        await this.notifications.notify(tx, events, {
          userId: card.assigneeId,
          kind: 'CARD_CHANGED',
          boardId: card.boardId,
          cardId,
          cardTitle: card.title,
          actorId,
          fields: ['column'],
        });
      }
      return result;
    });
  }
}

async function lockColumns(tx: Tx, ids: string[]): Promise<LockedColumn[]> {
  return tx.$queryRaw<LockedColumn[]>`
    SELECT id, card_count, wip_limit, is_done FROM columns WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
}

async function respread(tx: Tx, siblings: { id: string; position: string }[], lower: string | null): Promise<string> {
  const slot = lower === null ? 0 : siblings.filter((sibling) => sibling.position <= lower).length;
  const keys = spreadKeys(siblings.length + 1);
  const ids = siblings.map((sibling) => sibling.id);
  const finalKeys = siblings.map((_, index) => keys[index < slot ? index : index + 1] ?? '');
  await tx.$executeRaw`UPDATE cards SET position = id::text WHERE id = ANY(${ids}::uuid[])`;
  await tx.$executeRaw`
    UPDATE cards SET position = data.position
    FROM unnest(${ids}::uuid[], ${finalKeys}::text[]) AS data(id, position)
    WHERE cards.id = data.id`;
  return keys[slot] ?? '';
}
