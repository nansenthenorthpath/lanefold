import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { customFieldsToDefinitions } from './custom-definitions';
import { NotificationsService } from '../notifications/notifications.service';
import { keyBetween } from '../ordering/fractional-index';
import { PrismaService } from '../prisma/prisma.service';
import { Tx, TransactionRunner } from '../prisma/transaction-runner';
import { rowStream } from './csv-source';
import { parseRow, type FieldError, type Mapping, type ParseContext, type ParsedCard } from './row-parser';

const BATCH = 500;

interface Pending {
  rowNumber: number;
  values: string[];
  record: Record<string, string>;
}

interface Counts {
  created: number;
  updated: number;
  unchanged: number;
  failed: number;
}

@Injectable()
export class ImportsExecutor {
  private readonly logger = new Logger(ImportsExecutor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly transactions: TransactionRunner,
    private readonly notifications: NotificationsService,
  ) {}

  async run(importId: string): Promise<void> {
    const job = await this.prisma.import.findUnique({ where: { id: importId } });
    if (!job || !['QUEUED', 'RUNNING'].includes(job.status)) return;
    await this.prisma.import.update({
      where: { id: importId },
      data: { status: 'RUNNING', startedAt: job.startedAt ?? new Date() },
    });

    const mapping = job.mapping as Mapping;
    const context = await this.context(job.boardId, job.defaultColumnId);
    const headers = job.headers as string[];
    const offset = job.processedRows;
    let batch: Pending[] = [];
    let rowNumber = 1;

    try {
      for await (const values of rowStream(job.path, job.delimiter)) {
        rowNumber += 1;
        if (rowNumber - 1 <= offset) continue;
        const cells = (values as string[]).map(String);
        batch.push({
          rowNumber,
          values: cells,
          record: Object.fromEntries(headers.map((header, index) => [header, cells[index] ?? ''])),
        });
        if (batch.length >= BATCH) {
          await this.batch(job.id, job.boardId, job.actorId, mapping, context, job.updateExisting, batch);
          batch = [];
          if (await this.cancelRequested(importId)) return this.cancelled(importId, job.boardId, job.actorId, job.path);
        }
      }
      if (batch.length > 0)
        await this.batch(job.id, job.boardId, job.actorId, mapping, context, job.updateExisting, batch);
      if (await this.cancelRequested(importId)) return this.cancelled(importId, job.boardId, job.actorId, job.path);
    } catch (error) {
      this.logger.error(`Import ${importId} failed: ${String(error)}`);
      await this.prisma.import.update({
        where: { id: importId },
        data: {
          status: 'FAILED',
          error: String(error instanceof Error ? error.message : error).slice(0, 500),
          finishedAt: new Date(),
        },
      });
      await rm(job.path, { force: true });
      return;
    }
    await this.finish(importId, job.boardId, job.actorId, job.path, 'COMPLETED');
  }

  private async cancelRequested(importId: string): Promise<boolean> {
    const row = await this.prisma.import.findUnique({ where: { id: importId }, select: { cancelMode: true } });
    return row?.cancelMode != null;
  }

  private async cancelled(importId: string, boardId: string, actorId: string | null, path: string): Promise<void> {
    const row = await this.prisma.import.findUniqueOrThrow({ where: { id: importId } });
    if (row.cancelMode === 'rollback') {
      for (;;) {
        const removed = await this.prisma.$executeRaw`
          DELETE FROM cards WHERE id IN (SELECT id FROM cards WHERE import_id = ${importId}::uuid LIMIT 1000)`;
        if (removed === 0) break;
      }
      await this.prisma.import.update({ where: { id: importId }, data: { createdCount: 0 } });
      await this.finish(importId, boardId, actorId, path, 'ROLLED_BACK');
    } else {
      await this.finish(importId, boardId, actorId, path, 'CANCELLED');
    }
  }

  private async finish(
    importId: string,
    boardId: string,
    actorId: string | null,
    path: string,
    status: 'COMPLETED' | 'CANCELLED' | 'ROLLED_BACK',
  ): Promise<void> {
    const row = await this.prisma.import.update({ where: { id: importId }, data: { status, finishedAt: new Date() } });
    await rm(path, { force: true });
    await this.transactions.run(async (tx, events) => {
      events.emit({
        type: 'import.finished',
        boardId,
        data: { importId, status, created: row.createdCount, updated: row.updatedCount, failed: row.failedCount },
      });
      if (actorId) {
        await this.notifications.notifySystem(tx, events, {
          userId: actorId,
          boardId,
          summary: {
            kind: 'import',
            importId,
            status,
            created: row.createdCount,
            updated: row.updatedCount,
            failed: row.failedCount,
          },
        });
      }
    });
  }

  private async context(boardId: string, defaultColumnId: string | null): Promise<ParseContext> {
    const [columns, labels, fields, memberIds] = await Promise.all([
      this.prisma.column.findMany({ where: { boardId }, select: { id: true, name: true } }),
      this.prisma.label.findMany({ where: { boardId }, select: { id: true, name: true } }),
      this.prisma.customField.findMany({ where: { boardId } }),
      this.prisma.boardMember.findMany({ where: { boardId }, select: { userId: true } }),
    ]);
    const people = await this.prisma.user.findMany({
      where: { id: { in: memberIds.map((member) => member.userId) } },
      select: { id: true, email: true, name: true },
    });
    const membersByKey = new Map<string, string>();
    for (const person of people) {
      membersByKey.set(person.email.toLowerCase(), person.id);
      if (!membersByKey.has(person.name.toLowerCase())) membersByKey.set(person.name.toLowerCase(), person.id);
    }
    return {
      columnsByName: new Map(columns.map((column) => [column.name.toLowerCase(), column.id])),
      defaultColumnId,
      membersByKey,
      labelsByName: new Map(labels.map((label) => [label.name.toLowerCase(), label.id])),
      fields: customFieldsToDefinitions(fields),
    };
  }

  private async batch(
    importId: string,
    boardId: string,
    actorId: string | null,
    mapping: Mapping,
    context: ParseContext,
    updateExisting: boolean,
    rows: Pending[],
  ): Promise<void> {
    const failures: { rowNumber: number; values: string[]; errors: FieldError[] }[] = [];
    const parsed: { row: Pending; card: ParsedCard; touched: Set<string> }[] = [];
    for (const row of rows) {
      const result = parseRow(row.record, mapping, context);
      if (result.ok) parsed.push({ row, card: result.card, touched: result.touched });
      else failures.push({ rowNumber: row.rowNumber, values: row.values, errors: result.errors });
    }
    const counts: Counts = { created: 0, updated: 0, unchanged: 0, failed: 0 };

    await this.transactions.run(async (tx, events) => {
      const keys = parsed.flatMap((entry) => (entry.card.externalId ? [entry.card.externalId] : []));
      const existing =
        keys.length === 0
          ? []
          : await tx.card.findMany({
              where: { boardId, externalId: { in: keys } },
              include: { labels: { select: { labelId: true } } },
            });
      const existingByKey = new Map(existing.map((card) => [card.externalId as string, card]));
      const seenInBatch = new Set<string>();

      const toCreate: typeof parsed = [];
      for (const entry of parsed) {
        const key = entry.card.externalId;
        if (key) {
          if (seenInBatch.has(key)) {
            failures.push({
              rowNumber: entry.row.rowNumber,
              values: entry.row.values,
              errors: [{ field: 'externalId', reason: `The key "${key}" appears twice in this part of the file` }],
            });
            continue;
          }
          seenInBatch.add(key);
          const found = existingByKey.get(key);
          if (found) {
            if (!updateExisting) {
              failures.push({
                rowNumber: entry.row.rowNumber,
                values: entry.row.values,
                errors: [{ field: 'externalId', reason: `A card with the key "${key}" already exists` }],
              });
              continue;
            }
            const changed = await this.update(tx, events, boardId, actorId, found, entry.card, entry.touched);
            if (changed) counts.updated += 1;
            else counts.unchanged += 1;
            continue;
          }
        }
        toCreate.push(entry);
      }

      const created = await this.create(tx, importId, boardId, actorId, toCreate, failures);
      counts.created += created;
      counts.failed = failures.length;

      if (failures.length > 0) {
        await tx.importError.createMany({
          data: failures.flatMap((failure) =>
            failure.errors.map((error) => ({
              importId,
              rowNumber: failure.rowNumber,
              field: error.field,
              reason: error.reason,
              raw: failure.values,
            })),
          ),
        });
      }
      const last = rows[rows.length - 1] as Pending;
      await tx.import.update({
        where: { id: importId },
        data: {
          processedRows: last.rowNumber - 1,
          createdCount: { increment: counts.created },
          updatedCount: { increment: counts.updated },
          unchangedCount: { increment: counts.unchanged },
          failedCount: { increment: new Set(failures.map((failure) => failure.rowNumber)).size },
        },
      });
      events.emit({ type: 'import.progress', boardId, data: { importId, processedRows: last.rowNumber - 1 } });
    });
  }

  private async create(
    tx: Tx,
    importId: string,
    boardId: string,
    actorId: string | null,
    entries: { row: Pending; card: ParsedCard }[],
    failures: { rowNumber: number; values: string[]; errors: FieldError[] }[],
  ): Promise<number> {
    if (entries.length === 0) return 0;
    const columnIds = [...new Set(entries.map((entry) => entry.card.columnId))].sort();
    const locked = await tx.$queryRaw<{ id: string; name: string; card_count: number; wip_limit: number | null }[]>`
      SELECT id::text AS id, name, card_count, wip_limit FROM columns WHERE id = ANY(${columnIds}::uuid[]) ORDER BY id FOR UPDATE`;
    const room = new Map(
      locked.map((column) => [column.id, column.wip_limit === null ? Infinity : column.wip_limit - column.card_count]),
    );
    const names = new Map(locked.map((column) => [column.id, column.name]));
    const lastKeys = new Map<string, string | null>();
    for (const columnId of columnIds) {
      const last = await tx.card.findFirst({
        where: { columnId, archivedAt: null },
        orderBy: { position: 'desc' },
        select: { position: true },
      });
      lastKeys.set(columnId, last?.position ?? null);
    }

    const cards: Prisma.CardCreateManyInput[] = [];
    const links: { cardId: string; labelId: string; boardId: string }[] = [];
    const activity: Prisma.CardActivityCreateManyInput[] = [];
    for (const entry of entries) {
      const columnId = entry.card.columnId;
      if ((room.get(columnId) ?? 0) <= 0) {
        failures.push({
          rowNumber: entry.row.rowNumber,
          values: entry.row.values,
          errors: [{ field: 'column', reason: `The column "${names.get(columnId) ?? columnId}" is full (WIP limit)` }],
        });
        continue;
      }
      room.set(columnId, (room.get(columnId) ?? 0) - 1);
      const position = keyBetween(lastKeys.get(columnId) ?? null, null);
      lastKeys.set(columnId, position);
      const id = randomUUID();
      cards.push({
        id,
        boardId,
        columnId,
        title: entry.card.title,
        description: entry.card.description,
        position,
        assigneeId: entry.card.assigneeId,
        priority: entry.card.priority as never,
        deadline: entry.card.deadline,
        custom: entry.card.custom as Prisma.InputJsonObject,
        externalId: entry.card.externalId,
        importId,
        createdBy: actorId,
        labelIds: entry.card.labelIds,
      });
      for (const labelId of entry.card.labelIds) links.push({ cardId: id, labelId, boardId });
      activity.push({
        cardId: id,
        boardId,
        actorId,
        kind: 'created',
        source: 'import',
        changes: { title: { from: null, to: entry.card.title } },
      });
    }
    if (cards.length === 0) return 0;
    await tx.card.createMany({ data: cards });
    if (links.length > 0) await tx.cardLabel.createMany({ data: links });
    await tx.cardActivity.createMany({ data: activity });
    return cards.length;
  }

  private async update(
    tx: Tx,
    events: { emit: (event: { type: string; boardId: string; data: Record<string, unknown> }) => void },
    boardId: string,
    actorId: string | null,
    current: Prisma.CardGetPayload<{ include: { labels: { select: { labelId: true } } } }>,
    next: ParsedCard,
    touched: Set<string>,
  ): Promise<boolean> {
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    const data: Prisma.CardUncheckedUpdateInput = {};
    const note = (field: string, from: unknown, to: unknown) => {
      if (JSON.stringify(from) !== JSON.stringify(to)) changes[field] = { from, to };
    };
    if (next.title !== current.title) {
      note('title', current.title, next.title);
      data.title = next.title;
    }
    if (touched.has('description') && next.description !== current.description) {
      note('description', current.description, next.description);
      data.description = next.description;
    }
    if (touched.has('priority') && next.priority !== current.priority) {
      note('priority', current.priority, next.priority);
      data.priority = next.priority as never;
    }
    if (touched.has('assignee') && next.assigneeId !== current.assigneeId) {
      note('assigneeId', current.assigneeId, next.assigneeId);
      data.assigneeId = next.assigneeId;
    }
    if (touched.has('deadline') && next.deadline?.getTime() !== current.deadline?.getTime()) {
      note('deadline', current.deadline?.toISOString() ?? null, next.deadline?.toISOString() ?? null);
      data.deadline = next.deadline;
    }
    const customKeys = [...touched].filter((field) => field.startsWith('custom.')).map((field) => field.slice(7));
    if (customKeys.length > 0) {
      const merged = { ...(current.custom as Record<string, unknown>) };
      for (const key of customKeys) merged[key] = next.custom[key];
      for (const key of Object.keys(merged)) if (merged[key] === undefined) delete merged[key];
      if (
        JSON.stringify(Object.entries(merged).sort()) !==
        JSON.stringify(Object.entries(current.custom as Record<string, unknown>).sort())
      ) {
        note('custom', current.custom, merged);
        data.custom = merged as Prisma.InputJsonObject;
      }
    }
    const currentLabels = current.labels.map((link) => link.labelId).sort();
    const nextLabels = [...next.labelIds].sort();
    const labelsChanged = touched.has('labels') && JSON.stringify(currentLabels) !== JSON.stringify(nextLabels);
    if (labelsChanged) note('labelIds', currentLabels, nextLabels);

    if (Object.keys(changes).length === 0) return false;
    await tx.card.update({
      where: { id: current.id },
      data: { ...data, version: { increment: 1 }, updatedAt: new Date() },
    });
    if (labelsChanged) {
      await tx.cardLabel.deleteMany({ where: { cardId: current.id } });
      if (nextLabels.length > 0)
        await tx.cardLabel.createMany({
          data: nextLabels.map((labelId) => ({ cardId: current.id, labelId, boardId })),
        });
    }
    await tx.cardActivity.create({
      data: {
        cardId: current.id,
        boardId,
        actorId,
        kind: 'updated',
        source: 'import',
        changes: changes as Prisma.InputJsonObject,
      },
    });
    void events;
    return true;
  }
}
