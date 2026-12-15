import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from '../common/errors/app-exception';
import { keyBetween } from '../ordering/fractional-index';
import { PrismaService } from '../prisma/prisma.service';
import { Tx, TransactionRunner } from '../prisma/transaction-runner';
import { assertAssignee, assertColumn, assertLabels } from './card-references';
import { CardWithLabels, toCardDto } from './card-mapper';
import { ActivityPageDto, CardDto, CreateCardDto, UpdateCardDto } from './cards.dto';
import { mergeCustom, validateCustomValues } from './custom-values';

const WITH_LABELS = { labels: { select: { labelId: true } } } as const;

@Injectable()
export class CardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transactions: TransactionRunner,
  ) {}

  async get(cardId: string): Promise<CardDto> {
    const card = await this.prisma.card.findUnique({ where: { id: cardId }, include: WITH_LABELS });
    if (!card) throw new AppException(404, 'NOT_FOUND', 'The card was not found');
    return toCardDto(card);
  }

  create(boardId: string, actorId: string, dto: CreateCardDto): Promise<CardDto> {
    return this.transactions.run(async (tx, events) => {
      await assertColumn(tx, boardId, dto.columnId);
      if (dto.assigneeId) await assertAssignee(tx, boardId, dto.assigneeId);
      const labelIds = await assertLabels(tx, boardId, dto.labelIds ?? []);
      const custom = await this.checkedCustom(tx, boardId, dto.custom ?? {});
      await this.reserveSlot(tx, dto.columnId);

      const last = await tx.card.findFirst({
        where: { columnId: dto.columnId, archivedAt: null },
        orderBy: { position: 'desc' },
        select: { position: true },
      });
      const created = await tx.card.create({
        data: {
          boardId,
          columnId: dto.columnId,
          title: dto.title,
          description: dto.description ?? '',
          position: keyBetween(last?.position ?? null, null),
          assigneeId: dto.assigneeId ?? null,
          priority: (dto.priority as never) ?? 'MEDIUM',
          deadline: dto.deadline ? new Date(dto.deadline) : null,
          custom: mergeCustom({}, custom) as Prisma.InputJsonObject,
          createdBy: actorId,
        },
      });
      await tx.cardLabel.createMany({ data: labelIds.map((labelId) => ({ cardId: created.id, labelId, boardId })) });
      const card = await tx.card.findUniqueOrThrow({ where: { id: created.id }, include: WITH_LABELS });
      await tx.cardActivity.create({
        data: {
          cardId: card.id,
          boardId,
          actorId,
          kind: 'created',
          changes: { title: { from: null, to: card.title } },
        },
      });
      const result = toCardDto(card);
      events.emit({ type: 'card.created', boardId, data: { card: result } });
      return result;
    });
  }

  update(cardId: string, actorId: string, dto: UpdateCardDto): Promise<CardDto> {
    return this.transactions.run(async (tx, events) => {
      const current = await tx.card.findUnique({ where: { id: cardId }, include: WITH_LABELS });
      if (!current) throw new AppException(404, 'NOT_FOUND', 'The card was not found');
      if (current.version !== dto.version) throw this.conflict(current);

      const { boardId } = current;
      const changes: Record<string, { from: unknown; to: unknown }> = {};
      const data: Prisma.CardUncheckedUpdateManyInput = {};
      const note = (field: string, from: unknown, to: unknown) => {
        if (JSON.stringify(from) !== JSON.stringify(to)) changes[field] = { from, to };
      };

      if (dto.title !== undefined && dto.title !== current.title) {
        note('title', current.title, dto.title);
        data.title = dto.title;
      }
      if (dto.description !== undefined && dto.description !== current.description) {
        note('description', current.description, dto.description);
        data.description = dto.description;
      }
      if (dto.priority !== undefined && dto.priority !== current.priority) {
        note('priority', current.priority, dto.priority);
        data.priority = dto.priority as never;
      }
      if (dto.assigneeId !== undefined && dto.assigneeId !== current.assigneeId) {
        if (dto.assigneeId) await assertAssignee(tx, boardId, dto.assigneeId);
        note('assigneeId', current.assigneeId, dto.assigneeId);
        data.assigneeId = dto.assigneeId;
      }
      if (dto.deadline !== undefined) {
        const next = dto.deadline ? new Date(dto.deadline) : null;
        if (next?.getTime() !== current.deadline?.getTime()) {
          note('deadline', current.deadline?.toISOString() ?? null, next?.toISOString() ?? null);
          data.deadline = next;
        }
      }
      if (dto.custom !== undefined) {
        const checked = await this.checkedCustom(tx, boardId, dto.custom);
        const merged = mergeCustom(current.custom as Record<string, unknown>, checked);
        if (JSON.stringify(sorted(merged)) !== JSON.stringify(sorted(current.custom as Record<string, unknown>))) {
          note('custom', current.custom, merged);
          data.custom = merged as Prisma.InputJsonObject;
        }
      }

      let labelIds: string[] | undefined;
      if (dto.labelIds !== undefined) {
        labelIds = await assertLabels(tx, boardId, dto.labelIds);
        const before = current.labels.map((link) => link.labelId).sort();
        note('labelIds', before, [...labelIds].sort());
      }
      if (Object.keys(changes).length === 0) return toCardDto(current);

      const updated = await tx.card.updateMany({
        where: { id: cardId, version: dto.version },
        data: { ...data, version: { increment: 1 }, updatedAt: new Date() },
      });
      if (updated.count === 0) {
        const latest = await tx.card.findUniqueOrThrow({ where: { id: cardId }, include: WITH_LABELS });
        throw this.conflict(latest);
      }
      if (labelIds && changes.labelIds) {
        await tx.cardLabel.deleteMany({ where: { cardId } });
        await tx.cardLabel.createMany({ data: labelIds.map((labelId) => ({ cardId, labelId, boardId })) });
      }
      await tx.cardActivity.create({
        data: { cardId, boardId, actorId, kind: 'updated', changes: changes as Prisma.InputJsonObject },
      });
      const result = toCardDto(await tx.card.findUniqueOrThrow({ where: { id: cardId }, include: WITH_LABELS }));
      events.emit({ type: 'card.updated', boardId, data: { card: result } });
      return result;
    });
  }

  remove(cardId: string): Promise<void> {
    return this.transactions.run(async (tx, events) => {
      const card = await tx.card.findUnique({ where: { id: cardId }, select: { boardId: true, columnId: true } });
      if (!card) throw new AppException(404, 'NOT_FOUND', 'The card was not found');
      await tx.card.delete({ where: { id: cardId } });
      events.emit({ type: 'card.deleted', boardId: card.boardId, data: { cardId, columnId: card.columnId } });
    });
  }

  async activity(cardId: string): Promise<ActivityPageDto> {
    const rows = await this.prisma.cardActivity.findMany({
      where: { cardId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 200,
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        actorId: row.actorId,
        changes: row.changes as Record<string, unknown>,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  private async checkedCustom(tx: Tx, boardId: string, values: Record<string, unknown>) {
    if (Object.keys(values).length === 0) return {};
    const definitions = await tx.customField.findMany({ where: { boardId } });
    return validateCustomValues(definitions, values);
  }

  private async reserveSlot(tx: Tx, columnId: string): Promise<void> {
    const rows = await tx.$queryRaw<{ card_count: number; wip_limit: number | null }[]>`
      SELECT card_count, wip_limit FROM columns WHERE id = ${columnId}::uuid FOR UPDATE`;
    const column = rows[0];
    if (column?.wip_limit != null && column.card_count >= column.wip_limit) {
      throw new AppException(409, 'WIP_LIMIT_REACHED', `This column allows at most ${column.wip_limit} cards`, {
        wipLimit: column.wip_limit,
      });
    }
  }

  private conflict(current: CardWithLabels): AppException {
    return new AppException(409, 'CARD_CONFLICT', 'The card was changed by someone else', {
      current: toCardDto(current),
    });
  }
}

function sorted(value: Record<string, unknown>): [string, unknown][] {
  return Object.entries(value).sort(([a], [b]) => a.localeCompare(b));
}
