import { Injectable } from '@nestjs/common';
import { ChecklistItem, Prisma } from '@prisma/client';
import { loadCardDto } from '../cards/card-loader';
import { AppException } from '../common/errors/app-exception';
import { keyBetween, needsRebalance, spreadKeys } from '../ordering/fractional-index';
import { automationSource } from '../automation/automation-context';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { Tx, TransactionRunner } from '../prisma/transaction-runner';
import { EventSink } from '../realtime/events';
import {
  CHECKLIST_LIMIT,
  ChecklistDto,
  ChecklistItemDto,
  CreateChecklistItemDto,
  UpdateChecklistItemDto,
} from './checklist.dto';

const toItem = (item: ChecklistItem): ChecklistItemDto => ({
  id: item.id,
  text: item.text,
  done: item.done,
  position: item.position,
});

type Action = 'added' | 'checked' | 'unchecked' | 'renamed' | 'removed' | 'moved' | 'checkedAll';

async function lockCard(tx: Tx, cardId: string): Promise<{ boardId: string }> {
  const rows = await tx.$queryRaw<
    { board_id: string }[]
  >`SELECT board_id::text AS board_id FROM cards WHERE id = ${cardId}::uuid FOR UPDATE`;
  const row = rows[0];
  if (!row) throw new AppException(404, 'NOT_FOUND', 'The card was not found');
  return { boardId: row.board_id };
}

async function positionAfter(
  tx: Tx,
  cardId: string,
  afterId: string | null | undefined,
  movingId?: string,
): Promise<string> {
  const siblings = await tx.checklistItem.findMany({
    where: { cardId, ...(movingId ? { id: { not: movingId } } : {}) },
    orderBy: { position: 'asc' },
    select: { id: true, position: true },
  });
  let slot: number;
  if (afterId === undefined) slot = siblings.length;
  else if (afterId === null) slot = 0;
  else {
    const index = siblings.findIndex((item) => item.id === afterId);
    if (index === -1)
      throw new AppException(422, 'REFERENCE_INVALID', 'The item to place this one after is not in this checklist');
    slot = index + 1;
  }
  const lower = siblings[slot - 1]?.position ?? null;
  const upper = siblings[slot]?.position ?? null;
  const key = keyBetween(lower, upper);
  if (!needsRebalance(key)) return key;

  const keys = spreadKeys(siblings.length + 1);
  for (const item of siblings) await tx.checklistItem.update({ where: { id: item.id }, data: { position: item.id } });
  for (const [index, item] of siblings.entries()) {
    await tx.checklistItem.update({
      where: { id: item.id },
      data: { position: keys[index < slot ? index : index + 1] ?? item.id },
    });
  }
  return keys[slot] ?? key;
}

@Injectable()
export class ChecklistService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transactions: TransactionRunner,
    private readonly notifications: NotificationsService,
  ) {}

  async list(cardId: string): Promise<ChecklistDto> {
    const items = await this.prisma.checklistItem.findMany({ where: { cardId }, orderBy: { position: 'asc' } });
    return { items: items.map(toItem), total: items.length, done: items.filter((item) => item.done).length };
  }

  add(cardId: string, actorId: string | null, dto: CreateChecklistItemDto): Promise<ChecklistItemDto> {
    return this.transactions.run(async (tx, events) => {
      const { boardId } = await lockCard(tx, cardId);
      const count = await tx.checklistItem.count({ where: { cardId } });
      if (count >= CHECKLIST_LIMIT) {
        throw new AppException(422, 'CHECKLIST_FULL', `A checklist can hold at most ${CHECKLIST_LIMIT} items`);
      }
      const position = await positionAfter(tx, cardId, dto.afterId);
      const item = await tx.checklistItem.create({ data: { cardId, boardId, text: dto.text, position } });
      await this.finish(tx, events, { cardId, boardId, actorId, action: 'added', text: item.text });
      return toItem(item);
    });
  }

  update(itemId: string, actorId: string | null, dto: UpdateChecklistItemDto): Promise<ChecklistItemDto> {
    return this.transactions.run(async (tx, events) => {
      const found = await tx.checklistItem.findUnique({ where: { id: itemId }, select: { cardId: true } });
      if (!found) throw new AppException(404, 'NOT_FOUND', 'The checklist item was not found');
      const { boardId } = await lockCard(tx, found.cardId);
      const current = await tx.checklistItem.findUnique({ where: { id: itemId } });
      if (!current) throw new AppException(404, 'NOT_FOUND', 'The checklist item was not found');

      const data: Prisma.ChecklistItemUncheckedUpdateInput = {};
      let action: Action | null = null;
      let from: string | undefined;
      if (dto.text !== undefined && dto.text !== current.text) {
        data.text = dto.text;
        action = 'renamed';
        from = current.text;
      }
      if (dto.done !== undefined && dto.done !== current.done) {
        data.done = dto.done;
        action = dto.done ? 'checked' : 'unchecked';
      }
      if (dto.afterId !== undefined) {
        if (dto.afterId === itemId)
          throw new AppException(400, 'VALIDATION_FAILED', 'An item cannot be placed after itself');
        data.position = await positionAfter(tx, current.cardId, dto.afterId, itemId);
        action ??= 'moved';
      }
      if (action === null) return toItem(current);

      const item = await tx.checklistItem.update({ where: { id: itemId }, data });
      await this.finish(tx, events, { cardId: current.cardId, boardId, actorId, action, text: item.text, from });
      return toItem(item);
    });
  }

  remove(itemId: string, actorId: string | null): Promise<void> {
    return this.transactions.run(async (tx, events) => {
      const found = await tx.checklistItem.findUnique({ where: { id: itemId }, select: { cardId: true } });
      if (!found) throw new AppException(404, 'NOT_FOUND', 'The checklist item was not found');
      const { boardId } = await lockCard(tx, found.cardId);
      const current = await tx.checklistItem.findUnique({ where: { id: itemId } });
      if (!current) throw new AppException(404, 'NOT_FOUND', 'The checklist item was not found');
      await tx.checklistItem.delete({ where: { id: itemId } });
      await this.finish(tx, events, {
        cardId: current.cardId,
        boardId,
        actorId,
        action: 'removed',
        text: current.text,
      });
    });
  }

  checkAll(cardId: string, actorId: string | null): Promise<number> {
    return this.transactions.run(async (tx, events) => {
      const { boardId } = await lockCard(tx, cardId);
      const open = await tx.checklistItem.updateMany({ where: { cardId, done: false }, data: { done: true } });
      if (open.count > 0) {
        await this.finish(tx, events, { cardId, boardId, actorId, action: 'checkedAll', text: String(open.count) });
      }
      return open.count;
    });
  }

  private async finish(
    tx: Tx,
    events: EventSink,
    info: { cardId: string; boardId: string; actorId: string | null; action: Action; text: string; from?: string },
  ): Promise<void> {
    if (info.action !== 'moved') {
      await tx.cardActivity.create({
        data: {
          cardId: info.cardId,
          boardId: info.boardId,
          actorId: info.actorId,
          kind: 'checklist',
          source: automationSource() ?? null,
          changes: { action: info.action, text: info.text, ...(info.from === undefined ? {} : { from: info.from }) },
        },
      });
    }
    const card = await loadCardDto(tx, info.cardId);
    events.emit({ type: 'checklist.changed', boardId: info.boardId, data: { cardId: info.cardId, card } });
    if (card?.assigneeId && info.action !== 'moved') {
      await this.notifications.notify(tx, events, {
        userId: card.assigneeId,
        kind: 'CARD_CHANGED',
        boardId: info.boardId,
        cardId: info.cardId,
        cardTitle: card.title,
        actorId: info.actorId,
        fields: ['checklist'],
      });
    }
  }
}
