import { Injectable } from '@nestjs/common';
import { BoardRole } from '@lanefold/shared';
import { isUUID } from 'class-validator';
import { Clock } from '../common/clock';
import { AppException } from '../common/errors/app-exception';
import { NotificationsService } from '../notifications/notifications.service';
import { mentionRecipients } from '../notifications/notification-rules';
import { PrismaService } from '../prisma/prisma.service';
import { Tx, TransactionRunner } from '../prisma/transaction-runner';
import { canDelete, canEdit, editableUntil, extractMentions } from './comment-rules';
import { CommentDto, CommentPageDto } from './comments.dto';

interface Row {
  id: string;
  cardId: string;
  authorId: string | null;
  systemLabel: string | null;
  body: string;
  createdAt: Date;
  editedAt: Date | null;
}

const excerptOf = (body: string) => body.replace(/<@[0-9a-f-]{36}>/g, '@…').slice(0, 140);

const encode = (at: string, id: string) => Buffer.from(JSON.stringify({ at, id }), 'utf8').toString('base64url');

function decode(value: string): { at: string; id: string } {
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
    // reported below
  }
  throw new AppException(400, 'INVALID_CURSOR', 'The page cursor is not valid. Start from the first page');
}

@Injectable()
export class CommentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transactions: TransactionRunner,
    private readonly clock: Clock,
    private readonly notifications: NotificationsService,
  ) {}

  async list(cardId: string, limit: number, cursor: string | undefined): Promise<CommentPageDto> {
    const after = cursor ? decode(cursor) : null;
    const rows = await this.prisma.$queryRaw<(Row & { created_text: string })[]>`
      SELECT id::text AS id, card_id::text AS "cardId", author_id::text AS "authorId", system_label AS "systemLabel", body,
             created_at AS "createdAt", edited_at AS "editedAt", created_at::text AS created_text
      FROM comments
      WHERE card_id = ${cardId}::uuid
        AND (${after === null}::boolean OR (created_at, id) > (${after?.at ?? null}::timestamptz, ${after?.id ?? null}::uuid))
      ORDER BY created_at ASC, id ASC
      LIMIT ${limit + 1}`;
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: await this.present(this.prisma, page),
      nextCursor: rows.length > limit && last ? encode(last.created_text, last.id) : null,
    };
  }

  create(cardId: string, actorId: string | null, body: string, systemLabel?: string): Promise<CommentDto> {
    return this.transactions.run(async (tx, events) => {
      const card = await tx.card.findUnique({
        where: { id: cardId },
        select: { boardId: true, title: true, assigneeId: true },
      });
      if (!card) throw new AppException(404, 'NOT_FOUND', 'The card was not found');
      const mentions = await this.validMentions(tx, card.boardId, body);
      const created = await tx.comment.create({
        data: {
          cardId,
          boardId: card.boardId,
          authorId: actorId,
          systemLabel: actorId ? null : (systemLabel ?? 'system'),
          body,
        },
      });
      if (mentions.length > 0) {
        await tx.commentMention.createMany({
          data: mentions.map((userId) => ({ commentId: created.id, userId, boardId: card.boardId })),
        });
      }
      const [dto] = await this.present(tx, [created]);
      events.emit({ type: 'comment.created', boardId: card.boardId, data: { cardId, comment: dto } });
      const base = { boardId: card.boardId, cardId, cardTitle: card.title, actorId };
      const mentioned = mentionRecipients(mentions, actorId);
      for (const userId of mentioned) {
        await this.notifications.notify(tx, events, {
          ...base,
          userId,
          kind: 'MENTION',
          commentId: created.id,
          excerpt: excerptOf(body),
        });
      }
      if (card.assigneeId && !mentioned.includes(card.assigneeId)) {
        await this.notifications.notify(tx, events, {
          ...base,
          userId: card.assigneeId,
          kind: 'CARD_CHANGED',
          fields: ['comments'],
        });
      }
      return dto as CommentDto;
    });
  }

  update(commentId: string, actorId: string, body: string): Promise<CommentDto> {
    return this.transactions.run(async (tx, events) => {
      const current = await tx.comment.findUnique({ where: { id: commentId } });
      if (!current) throw new AppException(404, 'NOT_FOUND', 'The comment was not found');
      if (current.authorId !== actorId) throw new AppException(403, 'FORBIDDEN', 'You can edit only your own comments');
      if (!canEdit(current.authorId, actorId, current.createdAt, this.clock.now())) {
        throw new AppException(403, 'COMMENT_EDIT_EXPIRED', 'Comments can be edited only for 15 minutes after posting');
      }
      const mentions = await this.validMentions(tx, current.boardId, body);
      const updated = await tx.comment.update({ where: { id: commentId }, data: { body, editedAt: this.clock.now() } });
      await tx.commentMention.deleteMany({ where: { commentId } });
      if (mentions.length > 0) {
        await tx.commentMention.createMany({
          data: mentions.map((userId) => ({ commentId, userId, boardId: current.boardId })),
        });
      }
      const [dto] = await this.present(tx, [updated]);
      events.emit({
        type: 'comment.updated',
        boardId: current.boardId,
        data: { cardId: current.cardId, comment: dto },
      });
      return dto as CommentDto;
    });
  }

  remove(commentId: string, actorId: string, role: BoardRole): Promise<void> {
    return this.transactions.run(async (tx, events) => {
      const current = await tx.comment.findUnique({ where: { id: commentId } });
      if (!current) throw new AppException(404, 'NOT_FOUND', 'The comment was not found');
      if (!canDelete(role, current.authorId, actorId)) {
        throw new AppException(403, 'FORBIDDEN', 'Only the author or the board owner can delete this comment');
      }
      await tx.comment.delete({ where: { id: commentId } });
      events.emit({ type: 'comment.deleted', boardId: current.boardId, data: { cardId: current.cardId, commentId } });
    });
  }

  private async validMentions(tx: Tx, boardId: string, body: string): Promise<string[]> {
    const ids = extractMentions(body);
    if (ids.length === 0) return ids;
    const members = await tx.boardMember.findMany({
      where: { boardId, userId: { in: ids } },
      select: { userId: true },
    });
    const known = new Set(members.map((member) => member.userId));
    const unknown = ids.filter((id) => !known.has(id));
    if (unknown.length > 0) {
      throw new AppException(422, 'MENTION_INVALID', 'Only members of this board can be mentioned', {
        userIds: unknown,
      });
    }
    return ids;
  }

  private async present(
    db: Pick<PrismaService, 'comment' | 'commentMention' | 'user'>,
    rows: Row[],
  ): Promise<CommentDto[]> {
    if (rows.length === 0) return [];
    const [mentions, authors] = await Promise.all([
      db.commentMention.findMany({
        where: { commentId: { in: rows.map((row) => row.id) } },
        select: { commentId: true, userId: true },
      }),
      db.user.findMany({
        where: { id: { in: rows.flatMap((row) => (row.authorId ? [row.authorId] : [])) } },
        select: { id: true, name: true },
      }),
    ]);
    const names = new Map(authors.map((author) => [author.id, author.name]));
    return rows.map((row) => ({
      id: row.id,
      cardId: row.cardId,
      authorId: row.authorId,
      authorName: row.authorId ? (names.get(row.authorId) ?? null) : null,
      systemLabel: row.systemLabel,
      body: row.body,
      mentions: mentions
        .filter((entry) => entry.commentId === row.id)
        .map((entry) => entry.userId)
        .sort(),
      createdAt: row.createdAt.toISOString(),
      editedAt: row.editedAt?.toISOString() ?? null,
      editableUntil: editableUntil(row.createdAt).toISOString(),
    }));
  }
}
