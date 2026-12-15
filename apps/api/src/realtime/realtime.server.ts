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

type Ack = (result: { ok: boolean; code?: string }) => void;

const room = (boardId: string) => `board:${boardId}`;

@Injectable()
export class RealtimeServer implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeServer.name);
  private io?: Server;
  private subscriber?: Redis;

  constructor(
    private readonly adapterHost: HttpAdapterHost,
    private readonly config: ConfigService<Env, true>,
    private readonly jwt: JwtService,
    private readonly membership: MembershipService,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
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
    void this.subscriber.subscribe(EVENTS_CHANNEL);
    this.subscriber.on('message', (_channel, raw) => void this.deliver(raw));
  }

  async onModuleDestroy(): Promise<void> {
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
      if (typeof boardId === 'string') void socket.leave(room(boardId));
    });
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
