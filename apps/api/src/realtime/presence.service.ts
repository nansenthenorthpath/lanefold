import { Injectable } from '@nestjs/common';
import { Clock } from '../common/clock';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

export const PRESENCE_TTL_MS = 30_000;

export interface PresenceUser {
  userId: string;
  name: string;
}

export interface PresenceSnapshot {
  viewers: PresenceUser[];
  editing: Record<string, PresenceUser[]>;
}

const viewKey = (boardId: string) => `lanefold:presence:view:${boardId}`;
const editKey = (boardId: string) => `lanefold:presence:edit:${boardId}`;

@Injectable()
export class PresenceService {
  constructor(
    private readonly redis: RedisService,
    private readonly clock: Clock,
    private readonly prisma: PrismaService,
  ) {}

  private expiry(): number {
    return this.clock.now().getTime() + PRESENCE_TTL_MS;
  }

  async join(boardId: string, socketId: string, userId: string): Promise<void> {
    await this.redis.publisher.zadd(viewKey(boardId), this.expiry(), `${socketId}|${userId}`);
  }

  async leave(boardId: string, socketId: string, userId: string): Promise<void> {
    await this.redis.publisher.zrem(viewKey(boardId), `${socketId}|${userId}`);
    await this.stopEditing(boardId, socketId, userId);
  }

  async startEditing(boardId: string, cardId: string, socketId: string, userId: string): Promise<void> {
    await this.stopEditing(boardId, socketId, userId);
    await this.redis.publisher.zadd(editKey(boardId), this.expiry(), `${socketId}|${userId}|${cardId}`);
  }

  async stopEditing(boardId: string, socketId: string, userId: string): Promise<void> {
    const key = editKey(boardId);
    const members = await this.redis.publisher.zrange(key, 0, -1);
    const mine = members.filter((member) => member.startsWith(`${socketId}|${userId}|`));
    if (mine.length > 0) await this.redis.publisher.zrem(key, ...mine);
  }

  async heartbeat(boardId: string, socketId: string, userId: string): Promise<void> {
    const score = this.expiry();
    const pipeline = this.redis.publisher.pipeline();
    pipeline.zadd(viewKey(boardId), 'XX', score, `${socketId}|${userId}`);
    const edits = await this.redis.publisher.zrange(editKey(boardId), 0, -1);
    for (const member of edits) {
      if (member.startsWith(`${socketId}|${userId}|`)) pipeline.zadd(editKey(boardId), 'XX', score, member);
    }
    await pipeline.exec();
  }

  async snapshot(boardId: string): Promise<PresenceSnapshot> {
    const now = this.clock.now().getTime();
    const redis = this.redis.publisher;
    await redis.zremrangebyscore(viewKey(boardId), '-inf', now);
    await redis.zremrangebyscore(editKey(boardId), '-inf', now);
    const [views, edits] = await Promise.all([
      redis.zrange(viewKey(boardId), 0, -1),
      redis.zrange(editKey(boardId), 0, -1),
    ]);
    const viewerIds = new Set(views.map((member) => member.split('|')[1] ?? ''));
    const editing = new Map<string, Set<string>>();
    for (const member of edits) {
      const [, userId = '', cardId = ''] = member.split('|');
      if (!editing.has(cardId)) editing.set(cardId, new Set());
      editing.get(cardId)?.add(userId);
    }
    const allIds = new Set([...viewerIds, ...[...editing.values()].flatMap((ids) => [...ids])]);
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...allIds] } },
      select: { id: true, name: true },
      orderBy: { id: 'asc' },
    });
    const byId = new Map(users.map((user) => [user.id, { userId: user.id, name: user.name }]));
    const pick = (ids: Iterable<string>) =>
      [...ids].flatMap((id) => {
        const user = byId.get(id);
        return user ? [user] : [];
      });
    return {
      viewers: pick(viewerIds),
      editing: Object.fromEntries([...editing].map(([cardId, ids]) => [cardId, pick(ids)])),
    };
  }
}
