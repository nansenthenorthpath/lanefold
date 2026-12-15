import { INestApplication } from '@nestjs/common';
import { BoardRole } from '@prisma/client';
import { io, Socket } from 'socket.io-client';
import request from 'supertest';
import { createBoard, createUser, PASSWORD } from './support/factories';
import { createTestApp, TestApp } from './support/app';

interface BoardEvent {
  type: string;
  boardId: string;
  data: Record<string, unknown>;
}

describe('real-time events', () => {
  let ctx: TestApp;
  let second: TestApp;
  let http: INestApplication;
  let owner: { id: string; email: string };
  let editor: { id: string; email: string };
  let viewer: { id: string; email: string };
  let outsider: { id: string; email: string };
  const tokens: Record<string, string> = {};
  const sockets: Socket[] = [];
  const api = () => request(http.getHttpServer());
  const as = (user: { id: string }, clientId?: string) => ({
    Authorization: `Bearer ${tokens[user.id]}`,
    ...(clientId ? { 'X-Client-Id': clientId } : {}),
  });

  beforeAll(async () => {
    ctx = await createTestApp([], { listen: true });
    second = await createTestApp([], { listen: true });
    http = ctx.app;
    owner = await createUser(ctx.prisma);
    editor = await createUser(ctx.prisma);
    viewer = await createUser(ctx.prisma);
    outsider = await createUser(ctx.prisma);
    for (const user of [owner, editor, viewer, outsider]) {
      const response = await api().post('/api/auth/login').send({ email: user.email, password: PASSWORD });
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
    const other = await ctx.prisma.column.create({ data: { boardId: board.id, name: 'Done', position: 'T' } });
    return { boardId: board.id, columnId: column.id, otherColumnId: other.id };
  }

  async function connect(user: { id: string }, clientId: string, base = ctx.url) {
    const socket = io(base, {
      auth: { token: tokens[user.id], clientId },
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

  function collect(socket: Socket) {
    const events: BoardEvent[] = [];
    socket.on('board:event', (event: BoardEvent) => events.push(event));
    return events;
  }

  const join = (socket: Socket, boardId: string) =>
    new Promise<{ ok: boolean; code?: string }>((resolve) => socket.emit('board:join', { boardId }, resolve));

  const settle = (ms = 300) => new Promise((resolve) => setTimeout(resolve, ms));

  it('refuses a connection without a valid token', async () => {
    const socket = io(ctx.url, { auth: { token: 'nope' }, transports: ['websocket'], reconnection: false });
    sockets.push(socket);
    const error = await new Promise<Error>((resolve) => socket.once('connect_error', resolve));
    expect(error.message).toBe('UNAUTHORIZED');
  });

  it('lets members join and refuses outsiders', async () => {
    const { boardId } = await setup();
    expect((await join(await connect(viewer, 'v1'), boardId)).ok).toBe(true);
    const refused = await join(await connect(outsider, 'o1'), boardId);
    expect(refused).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    const missing = await join(await connect(owner, 'o2'), '00000000-0000-4000-8000-00000000dead');
    expect(missing).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });

  it('delivers card and column changes to other members, but not to the author', async () => {
    const { boardId, columnId, otherColumnId } = await setup();
    const author = await connect(editor, 'tab-author');
    const watcher = await connect(viewer, 'tab-watcher');
    const authorSecondTab = await connect(editor, 'tab-other');
    for (const socket of [author, watcher, authorSecondTab]) await join(socket, boardId);
    const authorEvents = collect(author);
    const watcherEvents = collect(watcher);
    const otherTabEvents = collect(authorSecondTab);

    const created = await api()
      .post(`/api/boards/${boardId}/cards`)
      .set(as(editor, 'tab-author'))
      .send({ title: 'Live', columnId })
      .expect(201);
    await api()
      .patch(`/api/cards/${created.body.id}`)
      .set(as(editor, 'tab-author'))
      .send({ version: 1, title: 'Live 2' })
      .expect(200);
    await api()
      .post(`/api/cards/${created.body.id}/move`)
      .set(as(editor, 'tab-author'))
      .send({ columnId: otherColumnId })
      .expect(200);
    await api().post(`/api/boards/${boardId}/columns`).set(as(owner, 'tab-owner')).send({ name: 'New' }).expect(201);
    await api().delete(`/api/cards/${created.body.id}`).set(as(editor, 'tab-author')).expect(204);
    await settle();

    expect(watcherEvents.map((event) => event.type)).toEqual([
      'card.created',
      'card.updated',
      'card.moved',
      'column.created',
      'card.deleted',
    ]);
    expect(otherTabEvents.map((event) => event.type)).toEqual(watcherEvents.map((event) => event.type));
    expect(authorEvents.map((event) => event.type)).toEqual(['column.created']);
    expect((watcherEvents[0]?.data.card as { title: string }).title).toBe('Live');
    expect(watcherEvents[2]?.data).toMatchObject({ fromColumnId: columnId });
  });

  it('publishes nothing for a change that did not commit', async () => {
    const { boardId, columnId } = await setup();
    const watcher = await connect(viewer, 'w');
    await join(watcher, boardId);
    const events = collect(watcher);
    const created = await api()
      .post(`/api/boards/${boardId}/cards`)
      .set(as(editor))
      .send({ title: 'A', columnId })
      .expect(201);
    await settle();
    events.length = 0;
    await api()
      .patch(`/api/cards/${created.body.id}`)
      .set(as(editor))
      .send({ version: 99, title: 'stale' })
      .expect(409);
    await api().post(`/api/boards/${boardId}/cards`).set(as(editor)).send({ title: '', columnId }).expect(400);
    await api()
      .post(`/api/boards/${boardId}/cards`)
      .set(as(editor))
      .send({ title: 'B', columnId, assigneeId: outsider.id })
      .expect(422);
    await settle();
    expect(events).toEqual([]);
  });

  it('does not deliver events of other boards', async () => {
    const first = await setup();
    const second2 = await setup();
    const watcher = await connect(viewer, 'w');
    await join(watcher, first.boardId);
    const events = collect(watcher);
    await api()
      .post(`/api/boards/${second2.boardId}/cards`)
      .set(as(editor))
      .send({ title: 'Elsewhere', columnId: second2.columnId })
      .expect(201);
    await settle();
    expect(events).toEqual([]);
  });

  it('stops delivering to a user who is removed from the board', async () => {
    const { boardId, columnId } = await setup();
    const watcher = await connect(viewer, 'w');
    await join(watcher, boardId);
    const events = collect(watcher);
    const revoked = new Promise<{ boardId: string }>((resolve) => watcher.once('board:revoked', resolve));
    await api().delete(`/api/boards/${boardId}/members/${viewer.id}`).set(as(owner)).expect(204);
    expect((await revoked).boardId).toBe(boardId);
    events.length = 0;
    await api()
      .post(`/api/boards/${boardId}/cards`)
      .set(as(editor))
      .send({ title: 'After removal', columnId })
      .expect(201);
    await settle();
    expect(events).toEqual([]);
    expect(await join(watcher, boardId)).toMatchObject({ ok: false, code: 'FORBIDDEN' });
  });

  it('carries an event from one api instance to a client connected to another', async () => {
    const { boardId, columnId } = await setup();
    const watcher = await connect(viewer, 'w', second.url);
    await join(watcher, boardId);
    const events = collect(watcher);
    await api()
      .post(`/api/boards/${boardId}/cards`)
      .set(as(editor))
      .send({ title: 'Across instances', columnId })
      .expect(201);
    await settle();
    expect(events.map((event) => event.type)).toEqual(['card.created']);
  });
  it('delivers exactly once to clients on every instance and skips the author on either one', async () => {
    const { boardId, columnId } = await setup();
    const onFirst = await connect(viewer, 'on-first', ctx.url);
    const onSecond = await connect(viewer, 'on-second', second.url);
    const authorOnSecond = await connect(editor, 'author-tab', second.url);
    for (const socket of [onFirst, onSecond, authorOnSecond]) await join(socket, boardId);
    const first = collect(onFirst);
    const other = collect(onSecond);
    const author = collect(authorOnSecond);
    await request(second.app.getHttpServer())
      .post(`/api/boards/${boardId}/cards`)
      .set(as(editor, 'author-tab'))
      .send({ title: 'Once per client', columnId })
      .expect(201);
    await settle();
    expect(first.map((event) => event.type)).toEqual(['card.created']);
    expect(other.map((event) => event.type)).toEqual(['card.created']);
    expect(author).toEqual([]);
  });
});
