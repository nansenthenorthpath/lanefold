import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpAdapterHost } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { isUUID } from 'class-validator';
import type Redis from 'ioredis';
import { Server, Socket } from 'socket.io';
import { can } from '../access/board-policy';
import { MembershipService } from '../access/membership.service';
import { Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { EVENTS_CHANNEL, PublishedEvent } from './events';
import { PresenceService } from './presence.service';
import { RealtimeBus } from './realtime-bus';

type Ack = (result: { ok: boolean; code?: string }) => void;

const room = (boardId: string) => `board:${boardId}`;
const SWEEP_MS = 10_000;

@Injectable()
export class RealtimeServer implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeServer.name);
  private io?: Server;
  private subscriber?: Redis;
  private sweeper?: NodeJS.Timeout;
  private closing = false;
  private readonly lastSeen = new Map<string, string>();

  constructor(
    private readonly adapterHost: HttpAdapterHost,
    private readonly config: ConfigService<Env, true>,
    private readonly jwt: JwtService,
    private readonly membership: MembershipService,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly presence: PresenceService,
    private readonly bus: RealtimeBus,
  ) {}

  onApplicationBootstrap(): void {
    const httpServer = this.adapterHost.httpAdapter?.getHttpServer();
    if (!httpServer) return;
    this.io = new Server(httpServer, {
      path: '/socket.io',
      cors: { origin: this.config.get('corsOrigins', { infer: true }) },
      serveClient: false,
    });
    this.io.use((socket, next) => void this.authenticate(socket, next));
    this.io.on('connection', (socket) => this.onConnection(socket));

    this.subscriber = this.redis.subscriber();
    this.subscriber.subscribe(EVENTS_CHANNEL).catch((error: unknown) => {
      if (!this.closing)
        this.logger.error(`Could not subscribe to events: ${error instanceof Error ? error.message : 'unknown error'}`);
    });
    this.subscriber.on('message', (_channel, raw) => void this.deliver(raw));
    this.sweeper = setInterval(() => void this.safely(() => this.sweep()), SWEEP_MS);
  }

  async onModuleDestroy(): Promise<void> {
    this.closing = true;
    clearInterval(this.sweeper);
    this.subscriber?.disconnect();
    await this.io?.close();
  }

  private async authenticate(socket: Socket, next: (error?: Error) => void): Promise<void> {
    const auth = socket.handshake.auth as { token?: unknown; clientId?: unknown };
    try {
      if (typeof auth.token !== 'string') throw new Error('missing token');
      const payload = await this.jwt.verifyAsync<{ sub: string }>(auth.token);
      socket.data.userId = payload.sub;
      socket.data.clientId = typeof auth.clientId === 'string' ? auth.clientId.slice(0, 64) : null;
      next();
    } catch {
      next(new Error('UNAUTHORIZED'));
    }
  }

  private onConnection(socket: Socket): void {
    void socket.join(`user:${socket.data.userId as string}`);
    socket.on('board:join', (payload: unknown, ack?: Ack) => void this.join(socket, payload, ack));
    socket.on('board:leave', (payload: unknown) => {
      const boardId = (payload as { boardId?: unknown } | null)?.boardId;
      if (typeof boardId === 'string') void this.safely(() => this.leave(socket, boardId));
    });
    socket.on('presence:heartbeat', () => void this.safely(() => this.beat(socket)));
    socket.on('presence:editing', (payload: unknown) => void this.safely(() => this.editing(socket, payload)));
    socket.on('disconnecting', () => void this.safely(() => this.dropAll(socket)));
  }

  private async safely(task: () => Promise<void>): Promise<void> {
    if (this.closing) return;
    try {
      await task();
    } catch (error) {
      this.logger.warn(`Presence update failed: ${String(error)}`);
    }
  }

  private boardsOf(socket: Socket): string[] {
    return [...socket.rooms].filter((name) => name.startsWith('board:')).map((name) => name.slice(6));
  }

  private async leave(socket: Socket, boardId: string): Promise<void> {
    await socket.leave(room(boardId));
    await this.presence.leave(boardId, socket.id, socket.data.userId as string);
    await this.announce(boardId);
  }

  private async dropAll(socket: Socket): Promise<void> {
    const userId = socket.data.userId as string;
    for (const boardId of this.boardsOf(socket)) {
      await this.presence.leave(boardId, socket.id, userId);
      await this.announce(boardId);
    }
  }

  private async beat(socket: Socket): Promise<void> {
    for (const boardId of this.boardsOf(socket)) {
      await this.presence.heartbeat(boardId, socket.id, socket.data.userId as string);
    }
  }

  private async editing(socket: Socket, payload: unknown): Promise<void> {
    const { boardId, cardId } = (payload ?? {}) as { boardId?: unknown; cardId?: unknown };
    if (typeof boardId !== 'string' || !socket.rooms.has(room(boardId))) return;
    const userId = socket.data.userId as string;
    if (typeof cardId === 'string' && isUUID(cardId)) {
      const role = await this.membership.roleOf(userId, boardId);
      if (!role || !can(role, 'card.write')) return;
      const card = await this.prisma.card.findFirst({ where: { id: cardId, boardId }, select: { id: true } });
      if (!card) return;
      await this.presence.startEditing(boardId, cardId, socket.id, userId);
    } else {
      await this.presence.stopEditing(boardId, socket.id, userId);
    }
    await this.announce(boardId);
  }

  private async announce(boardId: string): Promise<void> {
    const snapshot = await this.presence.snapshot(boardId);
    this.lastSeen.set(boardId, JSON.stringify(snapshot));
    await this.bus.publish([{ type: 'presence.changed', boardId, data: { ...snapshot } }]);
  }

  private async sweep(): Promise<void> {
    if (!this.io) return;
    for (const name of this.io.sockets.adapter.rooms.keys()) {
      if (!name.startsWith('board:')) continue;
      const boardId = name.slice(6);
      const snapshot = await this.presence.snapshot(boardId);
      if (JSON.stringify(snapshot) !== this.lastSeen.get(boardId)) await this.announce(boardId);
    }
  }

  private async join(socket: Socket, payload: unknown, ack?: Ack): Promise<void> {
    const reply: Ack = (result) => typeof ack === 'function' && ack(result);
    const boardId = (payload as { boardId?: unknown } | null)?.boardId;
    if (typeof boardId !== 'string' || !isUUID(boardId)) return reply({ ok: false, code: 'NOT_FOUND' });
    const board = await this.prisma.board.findUnique({ where: { id: boardId }, select: { id: true } });
    if (!board) return reply({ ok: false, code: 'NOT_FOUND' });
    const role = await this.membership.roleOf(socket.data.userId as string, boardId);
    if (!role || !can(role, 'board.read')) return reply({ ok: false, code: 'FORBIDDEN' });
    await socket.join(room(boardId));
    reply({ ok: true });
    await this.safely(async () => {
      await this.presence.join(boardId, socket.id, socket.data.userId as string);
      await this.announce(boardId);
    });
  }

  private async deliver(raw: string): Promise<void> {
    if (!this.io) return;
    let event: PublishedEvent;
    try {
      event = JSON.parse(raw) as PublishedEvent;
    } catch {
      this.logger.warn('Dropped a malformed event');
      return;
    }
    if (event.userId) {
      this.io
        .to(`user:${event.userId}`)
        .emit('user:event', { type: event.type, boardId: event.boardId, data: event.data, at: event.at });
      return;
    }
    if (event.type === 'presence.changed') {
      this.lastSeen.set(event.boardId, JSON.stringify(event.data));
      this.io.to(room(event.boardId)).emit('presence:update', { boardId: event.boardId, ...event.data });
      return;
    }
    const roomName = room(event.boardId);
    const members = this.io.sockets.adapter.rooms.get(roomName);
    if (!members) return;

    if (event.type === 'member.removed' || event.type === 'board.deleted') {
      const removedId = event.type === 'member.removed' ? (event.data.userId as string) : null;
      for (const id of [...members]) {
        const socket = this.io.sockets.sockets.get(id);
        if (!socket || (removedId !== null && socket.data.userId !== removedId)) continue;
        await socket.leave(roomName);
        socket.emit('board:revoked', { boardId: event.boardId });
      }
    }

    const remaining = this.io.sockets.adapter.rooms.get(roomName);
    if (!remaining) return;
    const payload = { type: event.type, boardId: event.boardId, data: event.data, at: event.at };
    for (const id of remaining) {
      const socket = this.io.sockets.sockets.get(id);
      if (!socket) continue;
      if (event.originClientId !== null && socket.data.clientId === event.originClientId) continue;
      socket.emit('board:event', payload);
    }
  }
}
