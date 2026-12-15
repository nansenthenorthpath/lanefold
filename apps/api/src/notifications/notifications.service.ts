import { Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { Clock } from '../common/clock';
import { AppException } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { Tx } from '../prisma/transaction-runner';
import { EventSink } from '../realtime/events';
import { NotificationDto, NotificationPageDto } from './notifications.dto';
import { Kind, windowStart } from './notification-rules';

export interface NotifyInput {
  userId: string;
  boardId: string;
  cardId: string;
  cardTitle: string;
  kind: Kind;
  actorId: string | null;
  fields?: string[];
  commentId?: string;
  excerpt?: string;
}

interface Row {
  id: string;
  kind: string;
  board_id: string;
  board_name: string;
  card_id: string | null;
  card_title: string | null;
  actor_id: string | null;
  actor_name: string | null;
  event_count: number;
  summary: Record<string, unknown>;
  created_at: Date;
  updated_at: Date;
  read_at: Date | null;
  updated_text: string;
}

const present = (row: Row): NotificationDto => ({
  id: row.id,
  kind: row.kind,
  boardId: row.board_id,
  boardName: row.board_name,
  cardId: row.card_id,
  cardTitle: row.card_title,
  actorId: row.actor_id,
  actorName: row.actor_name,
  eventCount: row.event_count,
  summary: row.summary,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
  read: row.read_at !== null,
});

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
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  async notify(tx: Tx, events: EventSink, input: NotifyInput): Promise<void> {
    if (input.userId === input.actorId) return;
    const member = await tx.boardMember.findUnique({
      where: { boardId_userId: { boardId: input.boardId, userId: input.userId } },
    });
    if (!member) return;

    const now = this.clock.now();
    const summary = {
      cardTitle: input.cardTitle,
      ...(input.fields ? { fields: input.fields } : {}),
      ...(input.commentId ? { commentId: input.commentId, excerpt: input.excerpt ?? '' } : {}),
    };

    let id: string | null;
    if (input.kind === 'MENTION') {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO notifications (user_id, board_id, card_id, kind, actor_id, window_start, summary, created_at, updated_at)
        VALUES (${input.userId}::uuid, ${input.boardId}::uuid, ${input.cardId}::uuid, 'MENTION', ${input.actorId}::uuid,
                ${windowStart(now)}, ${JSON.stringify(summary)}::jsonb, ${now}, ${now})
        ON CONFLICT ((summary ->> 'commentId'), user_id) WHERE kind = 'MENTION' DO NOTHING
        RETURNING id::text AS id`;
      id = rows[0]?.id ?? null;
    } else {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO notifications (user_id, board_id, card_id, kind, actor_id, window_start, summary, created_at, updated_at)
        VALUES (${input.userId}::uuid, ${input.boardId}::uuid, ${input.cardId}::uuid, ${input.kind}::notification_kind, ${input.actorId}::uuid,
                ${windowStart(now)}, ${JSON.stringify(summary)}::jsonb, ${now}, ${now})
        ON CONFLICT (user_id, card_id, kind, window_start) WHERE card_id IS NOT NULL AND kind <> 'MENTION'
        DO UPDATE SET
          event_count = notifications.event_count + 1,
          updated_at = ${now},
          read_at = NULL,
          actor_id = EXCLUDED.actor_id,
          summary = jsonb_set(
            EXCLUDED.summary,
            '{fields}',
            COALESCE((SELECT jsonb_agg(DISTINCT field) FROM jsonb_array_elements_text(
              COALESCE(notifications.summary -> 'fields', '[]'::jsonb) || COALESCE(EXCLUDED.summary -> 'fields', '[]'::jsonb)) AS field), '[]'::jsonb))
        RETURNING id::text AS id`;
      id = rows[0]?.id ?? null;
    }
    if (!id) return;

    const [row] = await this.rows(tx, { id, userId: input.userId });
    const unreadCount = await this.unread(tx, input.userId);
    events.emit({
      type: 'notification.changed',
      boardId: input.boardId,
      userId: input.userId,
      data: { notification: row ? present(row) : null, unreadCount },
    });
  }

  async notifySystem(
    tx: Tx,
    events: EventSink,
    input: { userId: string; boardId: string; summary: Record<string, unknown> },
  ): Promise<void> {
    const now = this.clock.now();
    const rows = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO notifications (user_id, board_id, card_id, kind, actor_id, window_start, summary, created_at, updated_at)
      VALUES (${input.userId}::uuid, ${input.boardId}::uuid, NULL, 'SYSTEM', NULL, ${windowStart(now)}, ${JSON.stringify(input.summary)}::jsonb, ${now}, ${now})
      RETURNING id::text AS id`;
    const id = rows[0]?.id;
    if (!id) return;
    const [row] = await this.rows(tx, { id, userId: input.userId });
    events.emit({
      type: 'notification.changed',
      boardId: input.boardId,
      userId: input.userId,
      data: { notification: row ? present(row) : null, unreadCount: await this.unread(tx, input.userId) },
    });
  }

  async list(
    userId: string,
    limit: number,
    cursor: string | undefined,
    unreadOnly: boolean,
  ): Promise<NotificationPageDto> {
    const after = cursor ? decode(cursor) : null;
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT n.id::text AS id, n.kind::text AS kind, n.board_id::text AS board_id, b.name AS board_name, n.card_id::text AS card_id,
             c.title AS card_title, n.actor_id::text AS actor_id, u.name AS actor_name, n.event_count, n.summary,
             n.created_at, n.updated_at, n.read_at, n.updated_at::text AS updated_text
      FROM notifications n
        JOIN boards b ON b.id = n.board_id
        JOIN board_members m ON m.board_id = n.board_id AND m.user_id = n.user_id
        LEFT JOIN cards c ON c.id = n.card_id
        LEFT JOIN users u ON u.id = n.actor_id
      WHERE n.user_id = ${userId}::uuid
        AND (NOT ${unreadOnly}::boolean OR n.read_at IS NULL)
        AND (${after === null}::boolean OR (n.updated_at, n.id) < (${after?.at ?? null}::timestamptz, ${after?.id ?? null}::uuid))
      ORDER BY n.updated_at DESC, n.id DESC
      LIMIT ${limit + 1}`;
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map(present),
      nextCursor: rows.length > limit && last ? encode(last.updated_text, last.id) : null,
      unreadCount: await this.unread(this.prisma, userId),
    };
  }

  async unreadCount(userId: string): Promise<number> {
    return this.unread(this.prisma, userId);
  }

  async markRead(userId: string, id: string): Promise<number> {
    const result = await this.prisma.notification.updateMany({
      where: { id, userId, readAt: null },
      data: { readAt: this.clock.now() },
    });
    const exists = result.count > 0 || (await this.prisma.notification.count({ where: { id, userId } })) > 0;
    if (!exists) throw new AppException(404, 'NOT_FOUND', 'The notification was not found');
    return this.unread(this.prisma, userId);
  }

  async markAllRead(userId: string): Promise<number> {
    await this.prisma.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: this.clock.now() } });
    return 0;
  }

  private async unread(db: Pick<PrismaService, '$queryRaw'>, userId: string): Promise<number> {
    const [row] = await db.$queryRaw<{ count: bigint }[]>`
      SELECT count(*) AS count FROM notifications n
        JOIN board_members m ON m.board_id = n.board_id AND m.user_id = n.user_id
      WHERE n.user_id = ${userId}::uuid AND n.read_at IS NULL`;
    return Number(row?.count ?? 0);
  }

  private rows(db: Pick<PrismaService, '$queryRaw'>, filter: { id: string; userId: string }): Promise<Row[]> {
    return db.$queryRaw<Row[]>`
      SELECT n.id::text AS id, n.kind::text AS kind, n.board_id::text AS board_id, b.name AS board_name, n.card_id::text AS card_id,
             c.title AS card_title, n.actor_id::text AS actor_id, u.name AS actor_name, n.event_count, n.summary,
             n.created_at, n.updated_at, n.read_at, n.updated_at::text AS updated_text
      FROM notifications n
        JOIN boards b ON b.id = n.board_id
        LEFT JOIN cards c ON c.id = n.card_id
        LEFT JOIN users u ON u.id = n.actor_id
      WHERE n.id = ${filter.id}::uuid AND n.user_id = ${filter.userId}::uuid`;
  }
}
