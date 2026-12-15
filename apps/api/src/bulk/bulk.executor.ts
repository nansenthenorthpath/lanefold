import { Injectable, Logger } from '@nestjs/common';
import { BULK_BACKGROUND_THRESHOLD } from '@lanefold/shared';
import { Prisma } from '@prisma/client';
import { AppException } from '../common/errors/app-exception';
import { CardMovesService } from '../cards/card-moves.service';
import { CardsService } from '../cards/cards.service';
import { CardLifecycleService } from '../lifecycle/card-lifecycle.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { TransactionRunner } from '../prisma/transaction-runner';
import { BulkAction, bulkActionSchema } from './bulk-schema';

const BATCH = 25;
const SOURCE = 'bulk';

type Outcome = { status: 'changed' } | { status: 'skipped'; reason: string };

@Injectable()
export class BulkExecutor {
  private readonly logger = new Logger(BulkExecutor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly transactions: TransactionRunner,
    private readonly cards: CardsService,
    private readonly moves: CardMovesService,
    private readonly lifecycle: CardLifecycleService,
    private readonly notifications: NotificationsService,
  ) {}

  async run(jobId: string): Promise<void> {
    const job = await this.prisma.bulkJob.findUnique({ where: { id: jobId } });
    if (!job) return;
    if (job.status === 'COMPLETED') return;
    const action = bulkActionSchema.parse(job.action);
    await this.prisma.bulkJob.update({
      where: { id: jobId },
      data: { status: 'RUNNING', startedAt: job.startedAt ?? new Date(), error: null },
    });

    for (;;) {
      const batch = await this.prisma.bulkJobItem.findMany({
        where: { jobId, status: 'pending' },
        orderBy: { seq: 'asc' },
        take: BATCH,
      });
      if (batch.length === 0) break;
      for (const item of batch) {
        const outcome = await this.apply(action, item.cardId, job.boardId, job.actorId);
        await this.prisma.bulkJobItem.update({
          where: { jobId_seq: { jobId, seq: item.seq } },
          data: outcome.status === 'changed' ? { status: 'changed' } : { status: 'skipped', reason: outcome.reason },
        });
      }
      await this.recount(jobId, job.boardId, job.actorId, false);
    }
    await this.recount(jobId, job.boardId, job.actorId, true);
  }

  private async recount(jobId: string, boardId: string, actorId: string | null, finished: boolean): Promise<void> {
    const rows = await this.prisma.$queryRaw<{ status: string; count: bigint }[]>`
      SELECT status, count(*) AS count FROM bulk_job_items WHERE job_id = ${jobId}::uuid GROUP BY status`;
    const count = (status: string) => Number(rows.find((row) => row.status === status)?.count ?? 0);
    const changed = count('changed');
    const skipped = count('skipped');
    const updated = await this.prisma.bulkJob.update({
      where: { id: jobId },
      data: {
        changed,
        skipped,
        processed: changed + skipped,
        ...(finished ? { status: 'COMPLETED', finishedAt: new Date() } : {}),
      },
    });
    if (!actorId) return;
    await this.transactions.run(async (tx, events) => {
      events.emit({
        type: 'bulk.progress',
        boardId,
        userId: actorId,
        data: { jobId, total: updated.total, processed: updated.processed, changed, skipped, status: updated.status },
      });
      if (finished && updated.total > BULK_BACKGROUND_THRESHOLD)
        await this.notifications.notifySystem(tx, events, {
          userId: actorId,
          boardId,
          summary: { kind: 'bulk', jobId, changed, skipped, total: updated.total, action: updated.action },
        });
    });
  }

  private async apply(action: BulkAction, cardId: string, boardId: string, actorId: string | null): Promise<Outcome> {
    try {
      const card = await this.prisma.card.findUnique({
        where: { id: cardId },
        select: {
          boardId: true,
          archivedAt: true,
          assigneeId: true,
          priority: true,
          columnId: true,
          labels: { select: { labelId: true } },
        },
      });
      if (!card || card.boardId !== boardId) return { status: 'skipped', reason: 'NOT_FOUND' };

      if (action.type === 'restore') {
        if (!card.archivedAt) return { status: 'skipped', reason: 'NOT_ARCHIVED' };
        await this.lifecycle.restore(cardId, actorId, SOURCE);
        return { status: 'changed' };
      }
      if (action.type === 'archive') {
        if (card.archivedAt) return { status: 'skipped', reason: 'ALREADY_ARCHIVED' };
        await this.lifecycle.archive(cardId, actorId, SOURCE);
        return { status: 'changed' };
      }
      if (card.archivedAt) return { status: 'skipped', reason: 'ARCHIVED' };

      switch (action.type) {
        case 'assign':
          if (card.assigneeId === action.assigneeId) return { status: 'skipped', reason: 'UNCHANGED' };
          await this.patch(cardId, actorId, { assigneeId: action.assigneeId });
          return { status: 'changed' };
        case 'priority':
          if (card.priority === action.priority) return { status: 'skipped', reason: 'UNCHANGED' };
          await this.patch(cardId, actorId, { priority: action.priority });
          return { status: 'changed' };
        case 'labels': {
          const current = card.labels.map((link) => link.labelId);
          const next = [...new Set([...current.filter((id) => !action.remove.includes(id)), ...action.add])];
          if (next.length === current.length && next.every((id) => current.includes(id)))
            return { status: 'skipped', reason: 'UNCHANGED' };
          await this.patch(cardId, actorId, { labelIds: next });
          return { status: 'changed' };
        }
        case 'move':
          if (card.columnId === action.columnId) return { status: 'skipped', reason: 'UNCHANGED' };
          await this.moves.move(cardId, actorId, { columnId: action.columnId }, SOURCE);
          return { status: 'changed' };
      }
    } catch (error) {
      if (error instanceof AppException)
        return { status: 'skipped', reason: error.code === 'CARD_ARCHIVED' ? 'ARCHIVED' : error.code };
      this.logger.error(`Bulk item ${cardId} failed: ${String(error)}`);
      return { status: 'skipped', reason: 'ERROR' };
    }
  }

  private patch(cardId: string, actorId: string | null, patch: Prisma.InputJsonObject): Promise<unknown> {
    return this.transactions.run((tx, events) =>
      this.cards.applyPatch(tx, events, cardId, actorId, patch as never, { source: SOURCE, ignoreVersion: true }),
    );
  }
}
