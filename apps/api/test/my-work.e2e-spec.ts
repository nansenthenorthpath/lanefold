import { BoardRole } from '@prisma/client';
import request from 'supertest';
import { createBoard, createUser, PASSWORD } from './support/factories';
import { createTestApp, TestApp } from './support/app';
import { FakeClock } from './support/fake-clock';

describe('my work and the board list', () => {
  let ctx: TestApp;
  const clock = new FakeClock(new Date('2026-12-15T12:00:00Z'));
  let user: { id: string; email: string };
  let other: { id: string; email: string };
  const tokens: Record<string, string> = {};
  const api = () => request(ctx.app.getHttpServer());
  const as = (who: { id: string }) => ({ Authorization: `Bearer ${tokens[who.id]}` });

  beforeAll(async () => {
    ctx = await createTestApp([], { clock });
    user = await createUser(ctx.prisma);
    other = await createUser(ctx.prisma);
    for (const who of [user, other]) {
      const response = await api().post('/api/auth/login').send({ email: who.email, password: PASSWORD });
      tokens[who.id] = response.body.accessToken;
    }
  });

  afterAll(() => ctx.close());

  async function board(name: string, wipLimit: number | null = null) {
    const created = await createBoard(
      ctx.prisma,
      [
        { userId: user.id, role: BoardRole.OWNER },
        { userId: other.id, role: BoardRole.EDITOR },
      ],
      name,
    );
    const todo = await ctx.prisma.column.create({
      data: { boardId: created.id, name: 'To do', position: 'M', wipLimit },
    });
    const done = await ctx.prisma.column.create({
      data: { boardId: created.id, name: 'Done', position: 'T', isDone: true },
    });
    return { id: created.id, todo: todo.id, done: done.id };
  }

  const card = (
    boardId: string,
    columnId: string,
    title: string,
    extra: { assigneeId?: string; deadline?: Date; archivedAt?: Date; position: string },
  ) => ctx.prisma.card.create({ data: { boardId, columnId, title, ...extra } });

  it('lists only my open, unarchived cards bucketed by deadline', async () => {
    const mine = await board('Mine');
    await card(mine.id, mine.todo, 'Overdue', {
      assigneeId: user.id,
      deadline: new Date('2026-12-10T00:00:00Z'),
      position: 'a',
    });
    await card(mine.id, mine.todo, 'Soon', {
      assigneeId: user.id,
      deadline: new Date('2026-12-20T00:00:00Z'),
      position: 'b',
    });
    await card(mine.id, mine.todo, 'Later', {
      assigneeId: user.id,
      deadline: new Date('2027-02-01T00:00:00Z'),
      position: 'c',
    });
    await card(mine.id, mine.todo, 'Undated', { assigneeId: user.id, position: 'd' });
    await card(mine.id, mine.done, 'Finished', { assigneeId: user.id, position: 'e' });
    await card(mine.id, mine.todo, 'Archived', { assigneeId: user.id, archivedAt: new Date(), position: 'f' });
    await card(mine.id, mine.todo, 'Theirs', { assigneeId: other.id, position: 'g' });

    const response = await api().get('/api/my-work').set(as(user)).expect(200);
    const items = (response.body as { title: string; bucket: string; boardName: string; columnName: string }[]).filter(
      (item) => item.boardName === 'Mine',
    );
    expect(items.map((item) => [item.title, item.bucket])).toEqual([
      ['Overdue', 'overdue'],
      ['Soon', 'soon'],
      ['Later', 'later'],
      ['Undated', 'none'],
    ]);
    expect(items.every((item) => item.columnName === 'To do')).toBe(true);
    await api().get('/api/my-work').expect(401);
  });

  it('adds columns, card count, WIP alert and last activity to the board list', async () => {
    const full = await board('Full board', 2);
    const calm = await createBoard(ctx.prisma, [{ userId: user.id, role: BoardRole.OWNER }], 'Calm board');
    await ctx.prisma.column.create({
      data: { boardId: calm.id, name: 'Open', position: 'M', wipLimit: 5 },
    });
    await card(full.id, full.todo, 'First', { position: 'a' });
    await card(full.id, full.todo, 'Second', { position: 'b' });
    await card(full.id, full.done, 'Third', { position: 'c' });

    const response = await api().get('/api/boards').set(as(user)).expect(200);
    const boards = response.body as {
      name: string;
      cardCount: number;
      wipAlert: boolean;
      lastActivityAt: string | null;
      columns: { name: string; cardCount: number; wipLimit: number | null; isDone: boolean }[];
    }[];
    const fullBoard = boards.find((item) => item.name === 'Full board');
    expect(fullBoard).toMatchObject({ cardCount: 3, wipAlert: true });
    expect(fullBoard?.columns).toEqual([
      { name: 'To do', cardCount: 2, wipLimit: 2, isDone: false },
      { name: 'Done', cardCount: 1, wipLimit: null, isDone: true },
    ]);
    expect(Date.parse(fullBoard?.lastActivityAt ?? '')).not.toBeNaN();

    const calmBoard = boards.find((item) => item.name === 'Calm board');
    expect(calmBoard).toMatchObject({ cardCount: 0, wipAlert: false, lastActivityAt: null });
  });
});
