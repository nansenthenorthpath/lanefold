import { Injectable } from '@nestjs/common';
import { AppException } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { TransactionRunner } from '../prisma/transaction-runner';
import { findPath } from './cycle';
import { DependenciesDto, RelatedCardDto } from './dependencies.dto';

interface RelatedRow {
  id: string;
  title: string;
  column_id: string | null;
  column_name: string | null;
  is_done: boolean | null;
  archived_at: Date | null;
}

const toRelated = (row: RelatedRow): RelatedCardDto => ({
  id: row.id,
  title: row.title,
  columnId: row.column_id,
  columnName: row.column_name,
  done: row.is_done === true,
  archived: row.archived_at !== null,
});

@Injectable()
export class DependenciesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transactions: TransactionRunner,
  ) {}

  async list(cardId: string): Promise<DependenciesDto> {
    const [blockedBy, blocks] = await Promise.all([
      this.prisma.$queryRaw<RelatedRow[]>`
        SELECT c.id::text AS id, c.title, c.column_id::text AS column_id, col.name AS column_name, col.is_done, c.archived_at
        FROM card_dependencies d JOIN cards c ON c.id = d.blocker_id LEFT JOIN columns col ON col.id = c.column_id
        WHERE d.blocked_id = ${cardId}::uuid ORDER BY c.title`,
      this.prisma.$queryRaw<RelatedRow[]>`
        SELECT c.id::text AS id, c.title, c.column_id::text AS column_id, col.name AS column_name, col.is_done, c.archived_at
        FROM card_dependencies d JOIN cards c ON c.id = d.blocked_id LEFT JOIN columns col ON col.id = c.column_id
        WHERE d.blocker_id = ${cardId}::uuid ORDER BY c.title`,
    ]);
    return { blockedBy: blockedBy.map(toRelated), blocks: blocks.map(toRelated) };
  }

  add(blockerId: string, blockedId: string, actorId: string): Promise<DependenciesDto> {
    if (blockerId === blockedId) {
      throw new AppException(422, 'DEPENDENCY_SELF', 'A card cannot block itself');
    }
    return this.transactions
      .run(async (tx, events) => {
        const cards = await tx.card.findMany({
          where: { id: { in: [blockerId, blockedId] } },
          select: { id: true, boardId: true, title: true },
        });
        const blocker = cards.find((card) => card.id === blockerId);
        const blocked = cards.find((card) => card.id === blockedId);
        if (!blocker) throw new AppException(404, 'NOT_FOUND', 'The card was not found');
        if (!blocked || blocked.boardId !== blocker.boardId) {
          throw new AppException(422, 'REFERENCE_INVALID', 'The other card does not belong to this board');
        }
        const boardId = blocker.boardId;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${boardId}, 7))`;

        const existing = await tx.cardDependency.findUnique({
          where: { blockerId_blockedId: { blockerId, blockedId } },
        });
        if (existing) return;

        const path = await findPath(tx, blockedId, blockerId);
        if (path) {
          const cycle = [blockerId, ...path];
          const titles = await tx.card.findMany({ where: { id: { in: cycle } }, select: { id: true, title: true } });
          const byId = new Map(titles.map((card) => [card.id, card.title]));
          const named = cycle.map((id) => ({ id, title: byId.get(id) ?? '' }));
          throw new AppException(
            422,
            'DEPENDENCY_CYCLE',
            `This would create a cycle: ${named.map((card) => `"${card.title}"`).join(' blocks ')}`,
            { path: named },
          );
        }

        await tx.cardDependency.create({ data: { blockerId, blockedId, boardId, createdBy: actorId } });
        await tx.cardActivity.createMany({
          data: [
            {
              cardId: blockerId,
              boardId,
              actorId,
              kind: 'dependency',
              changes: { blocks: { from: null, to: { id: blockedId, title: blocked.title } } },
            },
            {
              cardId: blockedId,
              boardId,
              actorId,
              kind: 'dependency',
              changes: { blockedBy: { from: null, to: { id: blockerId, title: blocker.title } } },
            },
          ],
        });
        events.emit({ type: 'dependencies.changed', boardId, data: { cardIds: [blockerId, blockedId] } });
      })
      .then(() => this.list(blockerId));
  }

  remove(blockerId: string, blockedId: string, actorId: string): Promise<void> {
    return this.transactions.run(async (tx, events) => {
      const edge = await tx.cardDependency.findUnique({ where: { blockerId_blockedId: { blockerId, blockedId } } });
      if (!edge) throw new AppException(404, 'NOT_FOUND', 'This dependency does not exist');
      const titles = await tx.card.findMany({
        where: { id: { in: [blockerId, blockedId] } },
        select: { id: true, title: true },
      });
      const name = (id: string) => ({ id, title: titles.find((card) => card.id === id)?.title ?? '' });
      await tx.cardDependency.delete({ where: { blockerId_blockedId: { blockerId, blockedId } } });
      await tx.cardActivity.createMany({
        data: [
          {
            cardId: blockerId,
            boardId: edge.boardId,
            actorId,
            kind: 'dependency',
            changes: { blocks: { from: name(blockedId), to: null } },
          },
          {
            cardId: blockedId,
            boardId: edge.boardId,
            actorId,
            kind: 'dependency',
            changes: { blockedBy: { from: name(blockerId), to: null } },
          },
        ],
      });
      events.emit({ type: 'dependencies.changed', boardId: edge.boardId, data: { cardIds: [blockerId, blockedId] } });
    });
  }
}
