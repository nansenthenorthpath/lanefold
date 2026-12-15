import { BoardRole } from '@prisma/client';
import { io, Socket } from 'socket.io-client';
import request from 'supertest';
import { PresenceService } from '../src/realtime/presence.service';
import { createBoard, createUser, PASSWORD } from './support/factories';
import { createTestApp, TestApp } from './support/app';
import { FakeClock } from './support/fake-clock';

interface Update {
  boardId: string;
  viewers: { userId: string; name: string }[];
  editing: Record<string, { userId: string }[]>;
}

describe('presence', () => {
  let ctx: TestApp;
  let second: TestApp;
  const clock = new FakeClock();
  const sockets: Socket[] = [];
  const tokens: Record<string, string> = {};
  let owner: { id: string; email: string };
  let editor: { id: string; email: string };
  let viewer: { id: string; email: string };

  beforeAll(async () => {
    ctx = await createTestApp([], { listen: true, clock });
    second = await createTestApp([], { listen: true, clock });
    owner = await createUser(ctx.prisma);
    editor = await createUser(ctx.prisma);
    viewer = await createUser(ctx.prisma);
    for (const user of [owner, editor, viewer]) {
      const response = await request(ctx.app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: user.email, password: PASSWORD });
      tokens[user.id] = response.body.accessToken;
    }
  });

  afterAll(async () => {
    for (const socket of sockets) socket.close();
    await ctx.close();
    await second.close();
  });

  async function setup() {
    const board = await createBoard(ctx.prisma, [
      { userId: owner.id, role: BoardRole.OWNER },
      { userId: editor.id, role: BoardRole.EDITOR },
      { userId: viewer.id, role: BoardRole.VIEWER },
    ]);
    const column = await ctx.prisma.column.create({ data: { boardId: board.id, name: 'To do', position: 'M' } });
    const card = await ctx.prisma.card.create({
      data: { boardId: board.id, columnId: column.id, title: 'Shared', position: 'M' },
    });
    return { boardId: board.id, cardId: card.id };
  }

  async function connect(user: { id: string }, base = ctx.url) {
    const socket = io(base, {
      auth: { token: tokens[user.id], clientId: `c-${Math.random()}` },
      transports: ['websocket'],
      reconnection: false,
    });
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', reject);
    });
    return socket;
  }

  const updates = (socket: Socket) => {
    const list: Update[] = [];
    socket.on('presence:update', (update: Update) => list.push(update));
    return list;
  };
  const join = (socket: Socket, boardId: string) =>
    new Promise<{ ok: boolean }>((resolve) => socket.emit('board:join', { boardId }, resolve));
  const until = async (check: () => boolean) => {
    for (let attempt = 0; attempt < 100 && !check(); attempt++) await new Promise((r) => setTimeout(r, 50));
    expect(check()).toBe(true);
  };
  const last = (list: Update[]): Update => list[list.length - 1] ?? { boardId: '', viewers: [], editing: {} };

  it('shows who is viewing the board on every instance and removes them when they leave', async () => {
    const { boardId } = await setup();
    const a = await connect(owner);
    const b = await connect(editor, second.url);
    const seenByA = updates(a);
    await join(a, boardId);
    await join(b, boardId);
    await until(() => last(seenByA).viewers.length === 2);
    expect(
      last(seenByA)
        .viewers.map((v) => v.userId)
        .sort(),
    ).toEqual([owner.id, editor.id].sort());

    b.emit('board:leave', { boardId });
    await until(() => last(seenByA).viewers.length === 1);
    expect(last(seenByA).viewers[0]?.userId).toBe(owner.id);
  });

  it('removes a viewer on disconnect and counts one user with two tabs once', async () => {
    const { boardId } = await setup();
    const watcher = await connect(owner);
    const seen = updates(watcher);
    await join(watcher, boardId);
    const tabOne = await connect(editor);
    const tabTwo = await connect(editor, second.url);
    await join(tabOne, boardId);
    await join(tabTwo, boardId);
    await until(() => last(seen).viewers.length === 2);
    tabOne.close();
    await new Promise((r) => setTimeout(r, 300));
    expect(last(seen).viewers).toHaveLength(2);
    tabTwo.close();
    await until(() => last(seen).viewers.length === 1);
  });

  it('shows who is editing a card, only for people who can edit', async () => {
    const { boardId, cardId } = await setup();
    const watcher = await connect(owner);
    const seen = updates(watcher);
    await join(watcher, boardId);
    const writer = await connect(editor, second.url);
    const reader = await connect(viewer);
    await join(writer, boardId);
    await join(reader, boardId);

    reader.emit('presence:editing', { boardId, cardId });
    writer.emit('presence:editing', { boardId, cardId });
    await until(() => (last(seen).editing[cardId] ?? []).length === 1);
    expect(last(seen).editing[cardId]?.[0]?.userId).toBe(editor.id);

    writer.emit('presence:editing', { boardId, cardId: null });
    await until(() => !last(seen).editing[cardId]);
  });

  it('expires entries that stop sending heartbeats and keeps those that do', async () => {
    const { boardId, cardId } = await setup();
    const presence = ctx.app.get(PresenceService);
    await presence.join(boardId, 'alive', owner.id);
    await presence.join(boardId, 'gone', editor.id);
    await presence.startEditing(boardId, cardId, 'gone', editor.id);
    clock.advanceMinutes(0.4);
    await presence.heartbeat(boardId, 'alive', owner.id);
    clock.advanceMinutes(0.4);
    const snapshot = await presence.snapshot(boardId);
    expect(snapshot.viewers.map((v) => v.userId)).toEqual([owner.id]);
    expect(snapshot.editing).toEqual({});
  });
});
