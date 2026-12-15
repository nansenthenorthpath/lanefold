import { INestApplication } from '@nestjs/common';
import { BoardRole } from '@prisma/client';
import request from 'supertest';
import { createBoard, createUser, PASSWORD } from './support/factories';
import { createTestApp, TestApp } from './support/app';

describe('activity paging and custom field editing', () => {
  let ctx: TestApp;
  let http: INestApplication;
  let owner: { id: string; email: string };
  let editor: { id: string; email: string };
  const tokens: Record<string, string> = {};
  const api = () => request(http.getHttpServer());
  const as = (user: { id: string }) => ({ Authorization: `Bearer ${tokens[user.id]}` });

  beforeAll(async () => {
    ctx = await createTestApp();
    http = ctx.app;
    owner = await createUser(ctx.prisma);
    editor = await createUser(ctx.prisma);
    for (const user of [owner, editor]) {
      const response = await api().post('/api/auth/login').send({ email: user.email, password: PASSWORD });
      tokens[user.id] = response.body.accessToken as string;
    }
  });
  afterAll(() => ctx.close());

  async function board() {
    const created = await createBoard(ctx.prisma, [
      { userId: owner.id, role: BoardRole.OWNER },
      { userId: editor.id, role: BoardRole.EDITOR },
    ]);
    const column = await ctx.prisma.column.create({ data: { boardId: created.id, name: 'To do', position: 'M' } });
    return { boardId: created.id, columnId: column.id };
  }

  describe('GET /cards/:id/activity', () => {
    it('pages through the whole history newest first without gaps or repeats', async () => {
      const { boardId, columnId } = await board();
      const created = await api()
        .post(`/api/boards/${boardId}/cards`)
        .set(as(editor))
        .send({ title: 'v0', columnId })
        .expect(201);
      for (let version = 1; version <= 24; version += 1) {
        await api()
          .patch(`/api/cards/${created.body.id}`)
          .set(as(editor))
          .send({ version, title: `v${version}` })
          .expect(200);
      }
      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const query: string = cursor ? `limit=10&cursor=${cursor}` : 'limit=10';
        const page = await api().get(`/api/cards/${created.body.id}/activity?${query}`).set(as(owner)).expect(200);
        expect(page.body.items.length).toBeLessThanOrEqual(10);
        seen.push(...page.body.items.map((item: { id: string }) => item.id));
        cursor = page.body.nextCursor as string | null;
        pages += 1;
      } while (cursor && pages < 10);
      expect(pages).toBe(3);
      expect(seen).toHaveLength(25);
      expect(new Set(seen).size).toBe(25);
      const all = await ctx.prisma.cardActivity.findMany({
        where: { cardId: created.body.id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
      expect(seen).toEqual(all.map((row) => row.id));
    });

    it('returns every item and no cursor when the history is short, and rejects bad paging input', async () => {
      const { boardId, columnId } = await board();
      const created = await api()
        .post(`/api/boards/${boardId}/cards`)
        .set(as(editor))
        .send({ title: 'short', columnId })
        .expect(201);
      const page = await api().get(`/api/cards/${created.body.id}/activity`).set(as(owner)).expect(200);
      expect(page.body.items).toHaveLength(1);
      expect(page.body.nextCursor).toBeNull();
      await api().get(`/api/cards/${created.body.id}/activity?limit=0`).set(as(owner)).expect(400);
      await api().get(`/api/cards/${created.body.id}/activity?limit=101`).set(as(owner)).expect(400);
      const bad = await api().get(`/api/cards/${created.body.id}/activity?cursor=garbage`).set(as(owner)).expect(400);
      expect(bad.body.code).toBe('INVALID_CURSOR');
    });
  });

  describe('PATCH /custom-fields/:id', () => {
    async function field(boardId: string, body: Record<string, unknown>) {
      const response = await api().post(`/api/boards/${boardId}/custom-fields`).set(as(owner)).send(body).expect(201);
      return response.body as { id: string; key: string; name: string; type: string; options: string[] | null };
    }

    it('renames a field and keeps its key, type and card values', async () => {
      const { boardId, columnId } = await board();
      const created = await field(boardId, { key: 'points', name: 'Points', type: 'NUMBER' });
      const card = await api()
        .post(`/api/boards/${boardId}/cards`)
        .set(as(editor))
        .send({ title: 'c', columnId, custom: { points: 5 } })
        .expect(201);
      const updated = await api()
        .patch(`/api/custom-fields/${created.id}`)
        .set(as(owner))
        .send({ name: 'Story points' })
        .expect(200);
      expect(updated.body).toMatchObject({ id: created.id, key: 'points', name: 'Story points', type: 'NUMBER' });
      const row = await ctx.prisma.card.findUniqueOrThrow({ where: { id: card.body.id } });
      expect(row.custom).toEqual({ points: 5 });
    });

    it('adds options to a select field and refuses to drop an option that cards still use', async () => {
      const { boardId, columnId } = await board();
      const created = await field(boardId, { key: 'env', name: 'Env', type: 'SELECT', options: ['dev', 'prod'] });
      await api()
        .post(`/api/boards/${boardId}/cards`)
        .set(as(editor))
        .send({ title: 'c', columnId, custom: { env: 'prod' } })
        .expect(201);
      const widened = await api()
        .patch(`/api/custom-fields/${created.id}`)
        .set(as(owner))
        .send({ options: ['dev', 'prod', 'qa'] })
        .expect(200);
      expect(widened.body.options).toEqual(['dev', 'prod', 'qa']);
      const refused = await api()
        .patch(`/api/custom-fields/${created.id}`)
        .set(as(owner))
        .send({ options: ['dev', 'qa'] })
        .expect(409);
      expect(refused.body.code).toBe('OPTION_IN_USE');
      expect(refused.body.details).toMatchObject({ options: ['prod'] });
      await api()
        .patch(`/api/custom-fields/${created.id}`)
        .set(as(owner))
        .send({ options: ['prod', 'qa'] })
        .expect(200);
    });

    it('rejects options on a non-select field, an empty body and a changed type', async () => {
      const { boardId } = await board();
      const text = await field(boardId, { key: 'note', name: 'Note', type: 'TEXT' });
      await api()
        .patch(`/api/custom-fields/${text.id}`)
        .set(as(owner))
        .send({ options: ['a'] })
        .expect(422);
      await api().patch(`/api/custom-fields/${text.id}`).set(as(owner)).send({}).expect(400);
      await api().patch(`/api/custom-fields/${text.id}`).set(as(owner)).send({ type: 'NUMBER' }).expect(400);
    });

    it('is owner only', async () => {
      const { boardId } = await board();
      const created = await field(boardId, { key: 'note', name: 'Note', type: 'TEXT' });
      await api().patch(`/api/custom-fields/${created.id}`).set(as(editor)).send({ name: 'x' }).expect(403);
    });
  });
});
