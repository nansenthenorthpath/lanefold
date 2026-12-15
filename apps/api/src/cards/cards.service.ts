import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { isUUID } from 'class-validator';
import { AppException } from '../common/errors/app-exception';
import { keyBetween } from '../ordering/fractional-index';
import { PrismaService } from '../prisma/prisma.service';
import { EventSink } from '../realtime/events';
import { Tx, TransactionRunner } from '../prisma/transaction-runner';
import { CardRelocated, retryWhileRelocated } from './card-relocated';
import { assertAssignee, assertColumn, assertLabels } from './card-references';
import { automationSource } from '../automation/automation-context';
import { AutomationService } from '../automation/automation.service';
import { NotificationsService } from '../notifications/notifications.service';
import { recipientsForChange } from '../notifications/notification-rules';
import { dependencyCounts, NO_DEPENDENCIES } from '../dependencies/dependency-counts';
import { CardWithLabels, toCardDto } from './card-mapper';
import { ActivityPageDto, CardDto, CreateCardDto, UpdateCardDto } from './cards.dto';
import { mergeCustom, validateCustomValues } from './custom-values';

interface ActivityRow {
  id: string;
  kind: string;
  actor_id: string | null;
  source: string | null;
  changes: Record<string, unknown>;
  created_at: Date;
  created_text: string;
}

function encodeActivityCursor(at: string, id: string): string {
  return Buffer.from(JSON.stringify({ at, id }), 'utf8').toString('base64url');
}

function decodeActivityCursor(value: string): { at: string; id: string } {
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as { at?: unknown; id?: unknown };
    if (
      typeof parsed.at === 'string' &&
      typeof parsed.id === 'string' &&
      isUUID(parsed.id) &&
      !Number.isNaN(Date.parse(parsed.at))
    ) {
      return { at: parsed.at, id: parsed.id };
    }
  } catch {
    // fall through to the error below
  }
  throw new AppException(400, 'INVALID_CURSOR', 'The page cursor is not valid. Start from the first page');
}

export type PatchInput = Omit<UpdateCardDto, 'version'> & { version?: number };

const WITH_LABELS = { labels: { select: { labelId: true } } } as const;

@Injectable()
export class CardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transactions: TransactionRunner,
    private readonly notifications: NotificationsService,
    private readonly automation: AutomationService,
  ) {}

  async get(cardId: string): Promise<CardDto> {
    const card = await this.prisma.card.findUnique({ where: { id: cardId }, include: WITH_LABELS });
    if (!card) throw new AppException(404, 'NOT_FOUND', 'The card was not found');
    const counts = await dependencyCounts(this.prisma, [cardId]);
    return toCardDto(card, counts.get(cardId));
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
      const result = toCardDto(card, NO_DEPENDENCIES);
      events.emit({ type: 'card.created', boardId, data: { card: result } });
      await this.automation.collect(tx, events, {
        boardId,
        cardId: card.id,
        cardTitle: card.title,
        event: { type: 'card.created' },
      });
      for (const recipient of recipientsForChange({
        actorId,
        assigneeBefore: null,
        assigneeAfter: card.assigneeId,
        otherFieldsChanged: false,
      })) {
        await this.notifications.notify(tx, events, {
          ...recipient,
          boardId,
          cardId: card.id,
          cardTitle: card.title,
          actorId,
        });
      }
      return result;
    });
  }

  update(cardId: string, actorId: string, dto: UpdateCardDto): Promise<CardDto> {
    return this.transactions.run((tx, events) => this.applyPatch(tx, events, cardId, actorId, dto, {}));
  }

  async applyPatch(
    tx: Tx,
    events: EventSink,
    cardId: string,
    actorId: string | null,
    dto: PatchInput,
    options: { source?: string; ignoreVersion?: boolean },
  ): Promise<CardDto> {
    {
      if (options.ignoreVersion) await tx.$queryRaw`SELECT id FROM cards WHERE id = ${cardId}::uuid FOR UPDATE`;
      const current = await tx.card.findUnique({ where: { id: cardId }, include: WITH_LABELS });
      if (!current) throw new AppException(404, 'NOT_FOUND', 'The card was not found');
      const expectedVersion = options.ignoreVersion ? current.version : (dto.version ?? current.version);
      if (current.version !== expectedVersion) throw await this.conflict(tx, current);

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
      if (Object.keys(changes).length === 0)
        return toCardDto(current, (await dependencyCounts(tx, [cardId])).get(cardId));

      const updated = await tx.card.updateMany({
        where: { id: cardId, version: expectedVersion },
        data: { ...data, version: { increment: 1 }, updatedAt: new Date() },
      });
      if (updated.count === 0) {
        const latest = await tx.card.findUniqueOrThrow({ where: { id: cardId }, include: WITH_LABELS });
        throw await this.conflict(tx, latest);
      }
      if (labelIds && changes.labelIds) {
        await tx.cardLabel.deleteMany({ where: { cardId } });
        await tx.cardLabel.createMany({ data: labelIds.map((labelId) => ({ cardId, labelId, boardId })) });
      }
      await tx.cardActivity.create({
        data: {
          cardId,
          boardId,
          actorId,
          kind: 'updated',
          source: options.source ?? automationSource() ?? null,
          changes: changes as Prisma.InputJsonObject,
        },
      });
      const result = toCardDto(
        await tx.card.findUniqueOrThrow({ where: { id: cardId }, include: WITH_LABELS }),
        (await dependencyCounts(tx, [cardId])).get(cardId),
      );
      events.emit({ type: 'card.updated', boardId, data: { card: result } });
      await this.automation.collect(tx, events, {
        boardId,
        cardId,
        cardTitle: result.title,
        event: { type: 'card.field_changed', fields: Object.keys(changes) },
      });
      const fields = Object.keys(changes).filter((field) => field !== 'assigneeId');
      for (const recipient of recipientsForChange({
        actorId,
        assigneeBefore: current.assigneeId,
        assigneeAfter: result.assigneeId,
        otherFieldsChanged: fields.length > 0,
      })) {
        await this.notifications.notify(tx, events, {
          ...recipient,
          boardId,
          cardId,
          cardTitle: result.title,
          actorId,
          fields,
        });
      }
      return result;
    }
  }

  remove(cardId: string): Promise<void> {
    return retryWhileRelocated(() => this.removeOnce(cardId));
  }

  private removeOnce(cardId: string): Promise<void> {
    return this.transactions.run(async (tx, events) => {
      const probe = await tx.card.findUnique({ where: { id: cardId }, select: { boardId: true, columnId: true } });
      if (!probe) throw new AppException(404, 'NOT_FOUND', 'The card was not found');
      if (probe.columnId) await tx.$queryRaw`SELECT id FROM columns WHERE id = ${probe.columnId}::uuid FOR UPDATE`;
      const card = await tx.card.findUnique({ where: { id: cardId }, select: { columnId: true } });
      if (!card) throw new AppException(404, 'NOT_FOUND', 'The card was not found');
      if (card.columnId !== probe.columnId) throw new CardRelocated();
      await tx.card.delete({ where: { id: cardId } });
      events.emit({ type: 'card.deleted', boardId: probe.boardId, data: { cardId, columnId: probe.columnId } });
    });
  }

  async activity(cardId: string, limit: number, cursor: string | undefined): Promise<ActivityPageDto> {
    const after = cursor ? decodeActivityCursor(cursor) : null;
    const rows = await this.prisma.$queryRaw<ActivityRow[]>`
      SELECT id, kind, actor_id, source, changes, created_at, created_at::text AS created_text
      FROM card_activity
      WHERE card_id = ${cardId}::uuid
        AND (${after === null}::boolean OR (created_at, id) < (${after?.at ?? null}::timestamptz, ${after?.id ?? null}::uuid))
      ORDER BY created_at DESC, id DESC
      LIMIT ${limit + 1}`;
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((row) => ({
        id: row.id,
        kind: row.kind,
        actorId: row.actor_id,
        source: row.source,
        changes: row.changes,
        createdAt: row.created_at.toISOString(),
      })),
      nextCursor: rows.length > limit && last ? encodeActivityCursor(last.created_text, last.id) : null,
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

  private async conflict(tx: Tx, current: CardWithLabels): Promise<AppException> {
    const counts = (await dependencyCounts(tx, [current.id])).get(current.id);
    return new AppException(409, 'CARD_CONFLICT', 'The card was changed by someone else', {
      current: toCardDto(current, counts),
    });
  }
}

function sorted(value: Record<string, unknown>): [string, unknown][] {
  return Object.entries(value).sort(([a], [b]) => a.localeCompare(b));
}
