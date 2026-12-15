import { Injectable } from '@nestjs/common';
import { automationSource } from '../automation/automation-context';
import { dependencyCounts } from '../dependencies/dependency-counts';
import { AppException } from '../common/errors/app-exception';
import { CardRelocated, retryWhileRelocated } from '../cards/card-relocated';
import { toCardDto } from '../cards/card-mapper';
import { CardDto } from '../cards/cards.dto';
import { keyBetween } from '../ordering/fractional-index';
import { Tx, TransactionRunner } from '../prisma/transaction-runner';
import { EventSink } from '../realtime/events';

const WITH_LABELS = { labels: { select: { labelId: true } } } as const;

async function lockColumn(tx: Tx, columnId: string): Promise<{ card_count: number; wip_limit: number | null }> {
  const rows = await tx.$queryRaw<{ card_count: number; wip_limit: number | null }[]>`
    SELECT card_count, wip_limit FROM columns WHERE id = ${columnId}::uuid FOR UPDATE`;
  const row = rows[0];
  if (!row) throw new CardRelocated();
  return row;
}

async function lockCard(tx: Tx, cardId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM cards WHERE id = ${cardId}::uuid FOR UPDATE`;
}

@Injectable()
export class CardLifecycleService {
  constructor(private readonly transactions: TransactionRunner) {}

  archive(cardId: string, actorId: string | null, source?: string): Promise<CardDto> {
    return retryWhileRelocated(() =>
      this.transactions.run((tx, events) => this.archiveOnce(tx, events, cardId, actorId, source)),
    );
  }

  restore(cardId: string, actorId: string | null, source?: string): Promise<CardDto> {
    return retryWhileRelocated(() =>
      this.transactions.run((tx, events) => this.restoreOnce(tx, events, cardId, actorId, source)),
    );
  }

  private async archiveOnce(
    tx: Tx,
    events: EventSink,
    cardId: string,
    actorId: string | null,
    source?: string,
  ): Promise<CardDto> {
    const probe = await tx.card.findUnique({
      where: { id: cardId },
      select: { boardId: true, columnId: true, archivedAt: true },
    });
    if (!probe) throw new AppException(404, 'NOT_FOUND', 'The card was not found');
    if (probe.archivedAt) throw new AppException(422, 'ALREADY_ARCHIVED', 'The card is already archived');
    if (probe.columnId) await lockColumn(tx, probe.columnId);
    await lockCard(tx, cardId);
    const card = await tx.card.findUnique({
      where: { id: cardId },
      select: { columnId: true, archivedAt: true, version: true },
    });
    if (!card) throw new AppException(404, 'NOT_FOUND', 'The card was not found');
    if (card.archivedAt) throw new AppException(422, 'ALREADY_ARCHIVED', 'The card is already archived');
    if (card.columnId !== probe.columnId) throw new CardRelocated();

    await tx.$executeRaw`
      UPDATE cards SET archived_at = now(), position = '~' || id::text, version = version + 1, updated_at = now()
      WHERE id = ${cardId}::uuid`;
    await tx.cardActivity.create({
      data: {
        cardId,
        boardId: probe.boardId,
        actorId,
        kind: 'archived',
        source: source ?? automationSource() ?? null,
        changes: {},
      },
    });
    const dto = await this.dto(tx, cardId);
    events.emit({
      type: 'card.archived',
      boardId: probe.boardId,
      data: { cardId, columnId: probe.columnId, card: dto },
    });
    return dto;
  }

  private async restoreOnce(
    tx: Tx,
    events: EventSink,
    cardId: string,
    actorId: string | null,
    source?: string,
  ): Promise<CardDto> {
    const probe = await tx.card.findUnique({
      where: { id: cardId },
      select: { boardId: true, columnId: true, archivedAt: true },
    });
    if (!probe) throw new AppException(404, 'NOT_FOUND', 'The card was not found');
    if (!probe.archivedAt) throw new AppException(422, 'NOT_ARCHIVED', 'The card is not archived');

    let columnId = probe.columnId;
    if (!columnId) {
      const first = await tx.column.findFirst({
        where: { boardId: probe.boardId },
        orderBy: { position: 'asc' },
        select: { id: true },
      });
      if (!first) throw new AppException(422, 'NO_COLUMN', 'The board has no column to restore the card into');
      columnId = first.id;
    }
    const column = await lockColumn(tx, columnId);
    await lockCard(tx, cardId);
    const card = await tx.card.findUnique({ where: { id: cardId }, select: { archivedAt: true, columnId: true } });
    if (!card?.archivedAt) throw new AppException(422, 'NOT_ARCHIVED', 'The card is not archived');
    if (card.columnId !== probe.columnId) throw new CardRelocated();
    if (column.wip_limit !== null && column.card_count >= column.wip_limit) {
      throw new AppException(409, 'WIP_LIMIT_REACHED', `This column allows at most ${column.wip_limit} cards`, {
        wipLimit: column.wip_limit,
      });
    }

    const last = await tx.card.findFirst({
      where: { columnId, archivedAt: null },
      orderBy: { position: 'desc' },
      select: { position: true },
    });
    const position = keyBetween(last?.position ?? null, null);
    await tx.card.update({
      where: { id: cardId },
      data: { archivedAt: null, columnId, position, version: { increment: 1 }, updatedAt: new Date() },
    });
    await tx.cardActivity.create({
      data: {
        cardId,
        boardId: probe.boardId,
        actorId,
        kind: 'restored',
        source: source ?? automationSource() ?? null,
        changes: {},
      },
    });
    const dto = await this.dto(tx, cardId);
    events.emit({ type: 'card.restored', boardId: probe.boardId, data: { card: dto } });
    return dto;
  }

  private async dto(tx: Tx, cardId: string): Promise<CardDto> {
    const card = await tx.card.findUniqueOrThrow({ where: { id: cardId }, include: WITH_LABELS });
    return toCardDto(card, (await dependencyCounts(tx, [cardId])).get(cardId));
  }
}
