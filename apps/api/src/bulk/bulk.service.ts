import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { BULK_BACKGROUND_THRESHOLD } from '@lanefold/shared';
import type { Queue } from 'bullmq';
import { isUUID } from 'class-validator';
import { AppException } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { SearchService } from '../search/search.service';
import { BulkAction, bulkRequestSchema } from './bulk-schema';
import { BulkExecutor } from './bulk.executor';
import { BulkJobDto, SkippedItemDto, SkippedPageDto } from './bulk.dto';

export const BULK_QUEUE = 'bulk';
const INSERT_CHUNK = 5000;
const SAMPLE = 100;

const encode = (seq: number) => Buffer.from(String(seq), 'utf8').toString('base64url');
function decode(value: string): number {
  const seq = Number(Buffer.from(value, 'base64url').toString('utf8'));
  if (!Number.isInteger(seq) || seq < 0)
    throw new AppException(400, 'INVALID_CURSOR', 'The page cursor is not valid. Start from the first page');
  return seq;
}

@Injectable()
export class BulkService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly search: SearchService,
    private readonly executor: BulkExecutor,
    @InjectQueue(BULK_QUEUE) private readonly queue: Queue,
  ) {}

  async create(boardId: string, actorId: string, body: { selection: unknown; action: unknown }): Promise<BulkJobDto> {
    const parsed = bulkRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppException(400, 'VALIDATION_FAILED', 'The bulk request is not valid', {
        fields: parsed.error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })),
      });
    }
    const { selection, action } = parsed.data;
    await this.checkReferences(boardId, action);

    const ids =
      'ids' in selection ? [...new Set(selection.ids)] : await this.search.matchingIds(boardId, selection.filter);
    if (ids.length === 0) throw new AppException(422, 'EMPTY_SELECTION', 'No cards match the selection');

    const job = await this.prisma.bulkJob.create({ data: { boardId, actorId, action, total: ids.length } });
    for (let start = 0; start < ids.length; start += INSERT_CHUNK) {
      const chunk = ids.slice(start, start + INSERT_CHUNK);
      await this.prisma.$executeRaw`
        INSERT INTO bulk_job_items (job_id, seq, card_id)
        SELECT ${job.id}::uuid, ${start}::int + t.ordinality::int - 1, t.card_id::uuid
        FROM unnest(${chunk}::text[]) WITH ORDINALITY AS t(card_id, ordinality)`;
    }

    if (ids.length > BULK_BACKGROUND_THRESHOLD) {
      try {
        await this.queue.add('run', { jobId: job.id }, { jobId: job.id });
      } catch {
        await this.prisma.bulkJob.update({
          where: { id: job.id },
          data: { status: 'FAILED', error: 'The background queue is not available' },
        });
        throw new AppException(
          503,
          'QUEUE_UNAVAILABLE',
          'The background queue is not available. Try again in a moment',
        );
      }
    } else {
      await this.executor.run(job.id);
    }
    return this.get(job.id);
  }

  async get(jobId: string): Promise<BulkJobDto> {
    const job = await this.prisma.bulkJob.findUnique({ where: { id: jobId } });
    if (!job) throw new AppException(404, 'NOT_FOUND', 'The bulk job was not found');
    const page = await this.skipped(jobId, SAMPLE, undefined);
    return {
      id: job.id,
      status: job.status,
      action: job.action as Record<string, unknown>,
      total: job.total,
      processed: job.processed,
      changed: job.changed,
      skipped: job.skipped,
      error: job.error,
      background: job.total > BULK_BACKGROUND_THRESHOLD,
      createdAt: job.createdAt.toISOString(),
      finishedAt: job.finishedAt?.toISOString() ?? null,
      skippedSample: page.items,
    };
  }

  async skipped(jobId: string, limit: number, cursor: string | undefined): Promise<SkippedPageDto> {
    const after = cursor ? decode(cursor) : -1;
    const rows = await this.prisma.$queryRaw<
      { seq: number; card_id: string; title: string | null; reason: string | null }[]
    >`
      SELECT i.seq, i.card_id::text AS card_id, c.title, i.reason
      FROM bulk_job_items i LEFT JOIN cards c ON c.id = i.card_id
      WHERE i.job_id = ${jobId}::uuid AND i.status = 'skipped' AND i.seq > ${after}::int
      ORDER BY i.seq LIMIT ${limit + 1}`;
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    const items: SkippedItemDto[] = page.map((row) => ({
      cardId: row.card_id,
      title: row.title,
      reason: row.reason ?? 'ERROR',
    }));
    return { items, nextCursor: rows.length > limit && last ? encode(last.seq) : null };
  }

  private async checkReferences(boardId: string, action: BulkAction): Promise<void> {
    const invalid = () => new AppException(422, 'REFERENCE_INVALID', 'The target does not belong to this board');
    if (action.type === 'assign' && action.assigneeId) {
      const member = await this.prisma.boardMember.findUnique({
        where: { boardId_userId: { boardId, userId: action.assigneeId } },
      });
      if (!member) throw invalid();
    }
    if (action.type === 'move') {
      const column = await this.prisma.column.findFirst({
        where: { id: action.columnId, boardId },
        select: { id: true },
      });
      if (!column) throw invalid();
    }
    if (action.type === 'labels') {
      const ids = [...new Set([...action.add, ...action.remove])];
      if (ids.length > 0 && (await this.prisma.label.count({ where: { boardId, id: { in: ids } } })) !== ids.length)
        throw invalid();
    }
  }
}

export const isJobId = (value: string) => isUUID(value);
