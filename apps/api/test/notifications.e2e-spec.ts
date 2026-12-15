import { INestApplication } from '@nestjs/common';
import { BoardRole } from '@prisma/client';
import request from 'supertest';
import { io, Socket } from 'socket.io-client';
import { createBoard, createUser, PASSWORD } from './support/factories';
import { createTestApp, TestApp } from './support/app';
import { FakeClock } from './support/fake-clock';

interface Item {
  id: string;
  kind: string;
  cardId: string;
  eventCount: number;
  read: boolean;
  cardTitle: string;
  actorName: string | null;
  summary: { fields?: string[]; excerpt?: string };
}

describe('in-app notifications', () => {
  let ctx: TestApp;
  let http: INestApplication;
  const clock = new FakeClock(new Date('2026-12-15T10:00:10Z'));
  let owner: { id: string; email: string };
  let editor: { id: string; email: string };
  let assignee: { id: string; email: string };
  let outsider: { id: string; email: string };
  const tokens: Record<string, string> = {};
  const sockets: Socket[] = [];
  const api = () => request(http.getHttpServer());
  const as = (user: { id: string }) => ({ Authorization: `Bearer ${tokens[user.id]}` });

  beforeAll(async () => {
    ctx = await createTestApp([], { clock, listen: true });
    http = ctx.app;
    owner = await createUser(ctx.prisma, 'Olena Owner');
    editor = await createUser(ctx.prisma, 'Eddie Editor');
    assignee = await createUser(ctx.prisma, 'Ann Assignee');
    outsider = await createUser(ctx.prisma, 'Out Sider');
    for (const user of [owner, editor, assignee, outsider]) {
      const response = await api().post('/api/auth/login').send({ email: user.email, password: PASSWORD });
      tokens[user.id] = response.body.accessToken;
    }
  });
  afterAll(async () => {
    for (const socket of sockets) socket.close();
    await ctx.close();
  });

  async function setup() {
    const board = await createBoard(ctx.prisma, [
      { userId: owner.id, role: BoardRole.OWNER },
      { userId: editor.id, role: BoardRole.EDITOR },
      { userId: assignee.id, role: BoardRole.EDITOR },
    ]);
    const column = await ctx.prisma.column.create({ data: { boardId: board.id, name: 'Todo', position: 'M' } });
    const other = await ctx.prisma.column.create({ data: { boardId: board.id, name: 'Doing', position: 'T' } });
    const card = await ctx.prisma.card.create({
      data: { boardId: board.id, columnId: column.id, title: 'Watched card', position: 'a1', assigneeId: assignee.id },
    });
    return { boardId: board.id, cardId: card.id, columnId: column.id, otherColumnId: other.id };
  }

  const inbox = async (user: { id: string }, query: Record<string, string> = {}) =>
    (await api().get('/api/notifications').query(query).set(as(user)).expect(200)).body as {
      items: Item[];
      unreadCount: number;
      nextCursor: string | null;
    };
  const edit = (cardId: string, version: number, body: Record<string, unknown>, user = editor) =>
    api()
      .patch(`/api/cards/${cardId}`)
      .set(as(user))
      .send({ version, ...body });

  it('creates exactly one notification for a mention, even if the person is named twice or the comment is edited', async () => {
    const { cardId } = await setup();
    const created = await api()
      .post(`/api/cards/${cardId}/comments`)
      .set(as(editor))
      .send({ body: `<@${owner.id}> and again <@${owner.id}>` })
      .expect(201);
    await api()
      .patch(`/api/comments/${created.body.id}`)
      .set(as(editor))
      .send({ body: `still <@${owner.id}>` })
      .expect(200);
    const result = await inbox(owner);
    const mentions = result.items.filter((item) => item.kind === 'MENTION');
    expect(mentions).toHaveLength(1);
    expect(mentions[0]).toMatchObject({ cardTitle: 'Watched card', actorName: 'Eddie Editor', eventCount: 1 });
    expect(mentions[0]?.summary.excerpt).toContain('@…');
  });

  it('never notifies someone about their own actions', async () => {
    const { cardId } = await setup();
    await api()
      .post(`/api/cards/${cardId}/comments`)
      .set(as(owner))
      .send({ body: `note to self <@${owner.id}>` })
      .expect(201);
    await edit(cardId, 1, { assigneeId: owner.id }, owner).expect(200);
    await edit(cardId, 2, { title: 'My own change' }, owner).expect(200);
    const result = await inbox(owner);
    expect(result.items.filter((item) => item.cardTitle === 'My own change')).toEqual([]);
    expect(
      result.items
        .filter((item) => item.kind === 'MENTION' || item.kind === 'ASSIGNED')
        .every((item) => item.cardTitle !== 'My own change'),
    ).toBe(true);
  });

  it('notifies a new assignee, and the assignee about later changes by someone else', async () => {
    const { cardId } = await setup();
    await edit(cardId, 1, { assigneeId: owner.id }).expect(200);
    const afterAssign = await inbox(owner);
    expect(afterAssign.items.map((item) => item.kind)).toContain('ASSIGNED');
    clock.advanceMinutes(5);
    await edit(cardId, 2, { priority: 'URGENT' }).expect(200);
    const afterChange = await inbox(owner);
    expect(afterChange.items.find((item) => item.kind === 'CARD_CHANGED')?.summary.fields).toEqual(['priority']);
  });

  it('merges several changes of one card within a minute into one notification and starts a new one in the next minute', async () => {
    const { cardId, otherColumnId } = await setup();
    clock.set(new Date('2026-12-16T09:00:05Z'));
    await edit(cardId, 1, { title: 'One' }).expect(200);
    clock.advanceMinutes(0.3);
    await edit(cardId, 2, { description: 'Two' }).expect(200);
    await api().post(`/api/cards/${cardId}/move`).set(as(editor)).send({ columnId: otherColumnId }).expect(200);
    await edit(cardId, 3, { priority: 'HIGH' }).expect(200);
    let result = await inbox(assignee);
    let changes = result.items.filter((item) => item.kind === 'CARD_CHANGED' && item.cardId === cardId);
    expect(changes).toHaveLength(1);
    expect(changes[0]?.eventCount).toBe(4);
    expect([...(changes[0]?.summary.fields ?? [])].sort()).toEqual(['column', 'description', 'priority', 'title']);

    clock.advanceMinutes(1);
    await edit(cardId, 4, { title: 'Later' }).expect(200);
    result = await inbox(assignee);
    changes = result.items.filter((item) => item.kind === 'CARD_CHANGED' && item.cardId === cardId);
    expect(changes).toHaveLength(2);
    expect(changes.map((item) => item.eventCount).sort()).toEqual([1, 4]);
  });

  it('keeps one notification when many changes arrive at the same time', async () => {
    const { cardId } = await setup();
    clock.set(new Date('2026-12-17T09:00:05Z'));
    const results = await Promise.all(Array.from({ length: 8 }, (_, index) => edit(cardId, 1, { title: `T${index}` })));
    const won = results.filter((response) => response.status === 200).length;
    expect(won).toBe(1);
    await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        api()
          .post(`/api/cards/${cardId}/checklist`)
          .set(as(editor))
          .send({ text: `step ${index}` }),
      ),
    );
    const changes = (await inbox(assignee)).items.filter(
      (item) => item.kind === 'CARD_CHANGED' && item.cardTitle.startsWith('T'),
    );
    expect(changes).toHaveLength(1);
    expect(changes[0]?.eventCount).toBe(7);
  });

  it('counts unread, marks one or all as read and brings a notification back when it changes again', async () => {
    const { cardId } = await setup();
    clock.set(new Date('2026-12-18T09:00:05Z'));
    await edit(cardId, 1, { title: 'A' }).expect(200);
    clock.advanceMinutes(2);
    await api()
      .post(`/api/cards/${cardId}/comments`)
      .set(as(editor))
      .send({ body: `hi <@${assignee.id}>` })
      .expect(201);
    expect(
      (await api().get('/api/notifications/unread-count').set(as(assignee)).expect(200)).body.count,
    ).toBeGreaterThanOrEqual(2);

    const first = (await inbox(assignee)).items[0] as Item;
    const afterOne = await api().post(`/api/notifications/${first.id}/read`).set(as(assignee)).expect(200);
    expect(afterOne.body.count).toBeGreaterThanOrEqual(1);
    expect((await inbox(assignee, { unread: 'true' })).items.map((item) => item.id)).not.toContain(first.id);

    await api().post('/api/notifications/read-all').set(as(assignee)).expect(200);
    expect((await api().get('/api/notifications/unread-count').set(as(assignee)).expect(200)).body.count).toBe(0);

    clock.advanceMinutes(2);
    await edit(cardId, 2, { title: 'B' }).expect(200);
    expect((await api().get('/api/notifications/unread-count').set(as(assignee)).expect(200)).body.count).toBe(1);
  });

  it('pages the inbox newest first without repeats', async () => {
    const { boardId, columnId } = await setup();
    clock.set(new Date('2026-12-19T09:00:05Z'));
    await ctx.prisma.boardMember.create({ data: { boardId, userId: outsider.id, role: 'VIEWER' } });
    for (let index = 0; index < 12; index += 1) {
      const card = await ctx.prisma.card.create({
        data: { boardId, columnId, title: `P${index}`, position: `p${index}`, assigneeId: outsider.id },
      });
      clock.advanceMinutes(1);
      await edit(card.id, 1, { title: `Q${index}` }).expect(200);
    }
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page: { items: Item[]; nextCursor: string | null } = await inbox(outsider, {
        limit: '5',
        ...(cursor ? { cursor } : {}),
      });
      seen.push(...page.items.map((item) => item.cardTitle));
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen).toEqual(Array.from({ length: 12 }, (_, index) => `Q${11 - index}`));
  });

  it('hides notifications of a board the person has left and never shows them to others', async () => {
    const { boardId, cardId } = await setup();
    clock.set(new Date('2026-12-20T09:00:05Z'));
    await edit(cardId, 1, { title: 'Visible' }).expect(200);
    const mine = (await inbox(assignee)).items.find((item) => item.cardTitle === 'Visible') as Item;
    await api().post(`/api/notifications/${mine.id}/read`).set(as(owner)).expect(404);
    await api().delete(`/api/boards/${boardId}/members/${assignee.id}`).set(as(owner)).expect(204);
    expect((await inbox(assignee)).items.find((item) => item.cardTitle === 'Visible')).toBeUndefined();
  });

  it('pushes the new notification and the unread count to the recipient only, in real time', async () => {
    const { cardId } = await setup();
    clock.set(new Date('2026-12-21T09:00:05Z'));
    const connect = async (user: { id: string }) => {
      const socket = io(ctx.url, {
        auth: { token: tokens[user.id], clientId: `c-${user.id}` },
        transports: ['websocket'],
        reconnection: false,
      });
      sockets.push(socket);
      await new Promise<void>((resolve, reject) => {
        socket.once('connect', () => resolve());
        socket.once('connect_error', reject);
      });
      const events: { type: string; data: { unreadCount: number; notification: { cardTitle: string } } }[] = [];
      socket.on('user:event', (event) => events.push(event));
      return events;
    };
    const mine = await connect(assignee);
    const theirs = await connect(owner);
    await edit(cardId, 1, { title: 'Pushed' }).expect(200);
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(mine).toHaveLength(1);
    expect(mine[0]?.type).toBe('notification.changed');
    expect(mine[0]?.data.notification.cardTitle).toBe('Pushed');
    expect(mine[0]?.data.unreadCount).toBeGreaterThanOrEqual(1);
    expect(theirs).toEqual([]);
  });
});
