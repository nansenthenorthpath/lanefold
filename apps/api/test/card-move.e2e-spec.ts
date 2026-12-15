import { INestApplication } from '@nestjs/common';
import { BoardRole } from '@prisma/client';
import request from 'supertest';
import { createBoard, createUser, PASSWORD } from './support/factories';
import { createTestApp, TestApp } from './support/app';

describe('card move', () => {
  let ctx: TestApp;
  let http: INestApplication;
  let owner: { id: string; email: string };
  let editor: { id: string; email: string };
  let viewer: { id: string; email: string };
  const headers: Record<string, { Authorization: string }> = {};
  const api = () => request(http.getHttpServer());
  const as = (user: { id: string }) => headers[user.id] as { Authorization: string };

  beforeAll(async () => {
    ctx = await createTestApp();
    http = ctx.app;
    owner = await createUser(ctx.prisma);
    editor = await createUser(ctx.prisma);
    viewer = await createUser(ctx.prisma);
    for (const user of [owner, editor, viewer]) {
      const response = await api().post('/api/auth/login').send({ email: user.email, password: PASSWORD });
      headers[user.id] = { Authorization: `Bearer ${response.body.accessToken}` };
    }
  });
  afterAll(() => ctx.close());

  async function board(columnLimits: (number | null)[] = [null, null]) {
    const created = await createBoard(ctx.prisma, [
      { userId: owner.id, role: BoardRole.OWNER },
      { userId: editor.id, role: BoardRole.EDITOR },
      { userId: viewer.id, role: BoardRole.VIEWER },
    ]);
    const columns = [];
    for (const [index, wipLimit] of columnLimits.entries()) {
      columns.push(
        await ctx.prisma.column.create({
          data: { boardId: created.id, name: `Col ${index}`, position: String.fromCharCode(66 + index * 10), wipLimit },
        }),
      );
    }
    return { boardId: created.id, columns };
  }

  async function card(boardId: string, columnId: string, title = 'Card') {
    const response = await api()
      .post(`/api/boards/${boardId}/cards`)
      .set(as(editor))
      .send({ title, columnId })
      .expect(201);
    return response.body as { id: string; position: string; version: number };
  }

  const move = (cardId: string, body: Record<string, unknown>, user = editor) =>
    api().post(`/api/cards/${cardId}/move`).set(as(user)).send(body);

  async function order(columnId: string) {
    const cards = await ctx.prisma.card.findMany({
      where: { columnId, archivedAt: null },
      orderBy: { position: 'asc' },
    });
    return cards.map((item) => item.title);
  }

  it('moves a card to another column, to the end by default', async () => {
    const { boardId, columns } = await board();
    const [from, to] = [columns[0]!.id, columns[1]!.id];
    const a = await card(boardId, from, 'A');
    await card(boardId, to, 'X');
    await move(a.id, { columnId: to }).expect(200);
    expect(await order(to)).toEqual(['X', 'A']);
    expect(await order(from)).toEqual([]);
    const counts = await ctx.prisma.column.findMany({ where: { boardId }, orderBy: { position: 'asc' } });
    expect(counts.map((column) => column.cardCount)).toEqual([0, 2]);
  });

  it('places a card first, last and between two others', async () => {
    const { boardId, columns } = await board();
    const [col, other] = [columns[0]!.id, columns[1]!.id];
    const a = await card(boardId, col, 'A');
    const b = await card(boardId, col, 'B');
    const c = await card(boardId, col, 'C');
    const x = await card(boardId, other, 'X');
    await move(x.id, { columnId: col, afterId: a.id }).expect(200);
    expect(await order(col)).toEqual(['A', 'X', 'B', 'C']);
    await move(c.id, { columnId: col, afterId: null }).expect(200);
    expect(await order(col)).toEqual(['C', 'A', 'X', 'B']);
    await move(c.id, { columnId: col }).expect(200);
    expect(await order(col)).toEqual(['A', 'X', 'B', 'C']);
    await move(b.id, { columnId: col, afterId: a.id }).expect(200);
    expect(await order(col)).toEqual(['A', 'B', 'X', 'C']);
  });

  it('touches only the moved row', async () => {
    const { boardId, columns } = await board();
    const col = columns[0]!.id;
    const cards = [];
    for (let index = 0; index < 8; index += 1) cards.push(await card(boardId, col, `c${index}`));
    const before = await ctx.prisma.card.findMany({ where: { columnId: col }, orderBy: { id: 'asc' } });
    await move(cards[7]!.id, { columnId: col, afterId: cards[1]!.id }).expect(200);
    const after = await ctx.prisma.card.findMany({ where: { columnId: col }, orderBy: { id: 'asc' } });
    const changed = after.filter((item, index) => item.position !== before[index]!.position);
    expect(changed.map((item) => item.id)).toEqual([cards[7]!.id]);
  });

  it('keeps the order correct after many moves into the same gap', async () => {
    const { boardId, columns } = await board();
    const col = columns[0]!.id;
    const anchor = await card(boardId, col, 'anchor');
    await card(boardId, col, 'tail');
    const movers = [];
    for (let index = 0; index < 50; index += 1) movers.push(await card(boardId, columns[1]!.id, `m${index}`));
    for (const mover of movers) await move(mover.id, { columnId: col, afterId: anchor.id }).expect(200);
    const titles = await order(col);
    expect(titles).toHaveLength(52);
    expect(titles[0]).toBe('anchor');
    expect(titles[51]).toBe('tail');
    expect(titles.slice(1, 51)).toEqual(movers.map((_, index) => `m${movers.length - 1 - index}`));
  });

  it('does not change the version, so a later edit made on an older view still works', async () => {
    const { boardId, columns } = await board();
    const a = await card(boardId, columns[0]!.id);
    const moved = await move(a.id, { columnId: columns[1]!.id }).expect(200);
    expect(moved.body.version).toBe(1);
    await api().patch(`/api/cards/${a.id}`).set(as(owner)).send({ version: 1, title: 'Edited after move' }).expect(200);
  });

  it('lets the last move win', async () => {
    const { boardId, columns } = await board([null, null, null]);
    const a = await card(boardId, columns[0]!.id);
    await Promise.all([move(a.id, { columnId: columns[1]!.id }), move(a.id, { columnId: columns[2]!.id })]);
    const final = await ctx.prisma.card.findUniqueOrThrow({ where: { id: a.id } });
    expect([columns[1]!.id, columns[2]!.id]).toContain(final.columnId);
    const counts = await ctx.prisma.column.findMany({ where: { boardId }, select: { cardCount: true } });
    expect(counts.reduce((sum, column) => sum + column.cardCount, 0)).toBe(1);
  });

  it('records the move in the history', async () => {
    const { boardId, columns } = await board();
    const a = await card(boardId, columns[0]!.id);
    await move(a.id, { columnId: columns[1]!.id }).expect(200);
    const activity = await api().get(`/api/cards/${a.id}/activity`).set(as(viewer)).expect(200);
    expect(activity.body.items[0]).toMatchObject({ kind: 'moved' });
    expect(activity.body.items[0].changes.columnId).toEqual({ from: columns[0]!.id, to: columns[1]!.id });
  });

  describe('WIP limit', () => {
    it('refuses a move into a full column and leaves everything unchanged', async () => {
      const { boardId, columns } = await board([null, 1]);
      await card(boardId, columns[1]!.id);
      const a = await card(boardId, columns[0]!.id);
      const response = await move(a.id, { columnId: columns[1]!.id }).expect(409);
      expect(response.body.code).toBe('WIP_LIMIT_REACHED');
      const unchanged = await ctx.prisma.card.findUniqueOrThrow({ where: { id: a.id } });
      expect(unchanged.columnId).toBe(columns[0]!.id);
    });

    it('still allows reordering inside a full column', async () => {
      const { boardId, columns } = await board([2, null]);
      const a = await card(boardId, columns[0]!.id, 'A');
      await card(boardId, columns[0]!.id, 'B');
      await move(a.id, { columnId: columns[0]!.id }).expect(200);
      expect(await order(columns[0]!.id)).toEqual(['B', 'A']);
    });

    it('lets exactly one of 20 parallel moves into a column with limit 5 and 4 cards succeed', async () => {
      const { boardId, columns } = await board([null, 5]);
      for (let index = 0; index < 4; index += 1) await card(boardId, columns[1]!.id, `in${index}`);
      const movers = [];
      for (let index = 0; index < 20; index += 1) movers.push(await card(boardId, columns[0]!.id, `m${index}`));
      const results = await Promise.all(movers.map((mover) => move(mover.id, { columnId: columns[1]!.id })));
      expect(results.filter((response) => response.status === 200)).toHaveLength(1);
      expect(results.filter((response) => response.status === 409)).toHaveLength(19);
      const target = await ctx.prisma.column.findUniqueOrThrow({ where: { id: columns[1]!.id } });
      expect(target.cardCount).toBe(5);
      expect(await ctx.prisma.card.count({ where: { columnId: columns[1]!.id } })).toBe(5);
    });

    it('does not deadlock when cards cross between two columns at the same time', async () => {
      const { boardId, columns } = await board([null, null]);
      const left = [];
      const right = [];
      for (let index = 0; index < 10; index += 1) {
        left.push(await card(boardId, columns[0]!.id));
        right.push(await card(boardId, columns[1]!.id));
      }
      const results = await Promise.all([
        ...left.map((item) => move(item.id, { columnId: columns[1]!.id })),
        ...right.map((item) => move(item.id, { columnId: columns[0]!.id })),
      ]);
      expect(results.every((response) => response.status === 200)).toBe(true);
      const counts = await ctx.prisma.column.findMany({ where: { boardId }, select: { cardCount: true } });
      expect(counts.map((column) => column.cardCount)).toEqual([10, 10]);
    });
  });

  describe('rules', () => {
    it('rejects a column or reference from another board', async () => {
      const first = await board();
      const second = await board();
      const a = await card(first.boardId, first.columns[0]!.id);
      const foreign = await card(second.boardId, second.columns[0]!.id);
      expect((await move(a.id, { columnId: second.columns[0]!.id }).expect(422)).body.code).toBe('REFERENCE_INVALID');
      expect((await move(a.id, { columnId: first.columns[1]!.id, afterId: foreign.id }).expect(422)).body.code).toBe(
        'REFERENCE_INVALID',
      );
    });

    it('rejects placing a card after itself or after a card in another column', async () => {
      const { boardId, columns } = await board();
      const a = await card(boardId, columns[0]!.id);
      const b = await card(boardId, columns[0]!.id);
      await move(a.id, { columnId: columns[0]!.id, afterId: a.id }).expect(400);
      await move(a.id, { columnId: columns[1]!.id, afterId: b.id }).expect(422);
    });

    it('does not move an archived card', async () => {
      const { boardId, columns } = await board();
      const a = await card(boardId, columns[0]!.id);
      await ctx.prisma.card.update({ where: { id: a.id }, data: { archivedAt: new Date() } });
      expect((await move(a.id, { columnId: columns[1]!.id }).expect(422)).body.code).toBe('CARD_ARCHIVED');
    });

    it('forbids viewers', async () => {
      const { boardId, columns } = await board();
      const a = await card(boardId, columns[0]!.id);
      await move(a.id, { columnId: columns[1]!.id }, viewer).expect(403);
    });
  });
});
