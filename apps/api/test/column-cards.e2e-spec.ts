import { INestApplication } from '@nestjs/common';
import { BoardRole } from '@prisma/client';
import request from 'supertest';
import { createBoard, createUser, PASSWORD } from './support/factories';
import { createTestApp, TestApp } from './support/app';

describe('cards of a column', () => {
  let ctx: TestApp;
  let http: INestApplication;
  let owner: { id: string; email: string };
  let outsider: { id: string; email: string };
  const tokens: Record<string, string> = {};
  const api = () => request(http.getHttpServer());
  const as = (user: { id: string }) => ({ Authorization: `Bearer ${tokens[user.id]}` });

  beforeAll(async () => {
    ctx = await createTestApp();
    http = ctx.app;
    owner = await createUser(ctx.prisma);
    outsider = await createUser(ctx.prisma);
    for (const user of [owner, outsider]) {
      const response = await api().post('/api/auth/login').send({ email: user.email, password: PASSWORD });
      tokens[user.id] = response.body.accessToken;
    }
  });
  afterAll(() => ctx.close());

  async function column(cards: number) {
    const board = await createBoard(ctx.prisma, [{ userId: owner.id, role: BoardRole.OWNER }]);
    const col = await ctx.prisma.column.create({ data: { boardId: board.id, name: 'C', position: 'M' } });
    for (let index = 0; index < cards; index += 1) {
      await ctx.prisma.card.create({
        data: {
          boardId: board.id,
          columnId: col.id,
          title: `card ${index}`,
          position: `p${String(index).padStart(4, '0')}`,
        },
      });
    }
    return col.id;
  }

  it('returns cards in position order and walks all pages without gaps or repeats', async () => {
    const columnId = await column(25);
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const response: { body: { items: { title: string }[]; nextCursor: string | null } } = await api()
        .get(`/api/columns/${columnId}/cards`)
        .query({ limit: 10, ...(cursor ? { cursor } : {}) })
        .set(as(owner))
        .expect(200);
      seen.push(...response.body.items.map((card) => card.title));
      cursor = response.body.nextCursor;
    } while (cursor);
    expect(seen).toEqual(Array.from({ length: 25 }, (_, index) => `card ${index}`));
  });

  it('leaves out archived cards', async () => {
    const columnId = await column(3);
    await ctx.prisma.card.updateMany({ where: { columnId, title: 'card 1' }, data: { archivedAt: new Date() } });
    const response = await api().get(`/api/columns/${columnId}/cards`).set(as(owner)).expect(200);
    expect(response.body.items.map((card: { title: string }) => card.title)).toEqual(['card 0', 'card 2']);
  });

  it('refuses outsiders and bad parameters', async () => {
    const columnId = await column(1);
    await api().get(`/api/columns/${columnId}/cards`).set(as(outsider)).expect(403);
    await api().get(`/api/columns/${columnId}/cards`).query({ limit: 0 }).set(as(owner)).expect(400);
    await api().get(`/api/columns/${columnId}/cards`).query({ limit: 100000 }).set(as(owner)).expect(400);
  });
});
