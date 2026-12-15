import { INestApplication } from '@nestjs/common';
import { BoardRole } from '@prisma/client';
import request from 'supertest';
import { createBoard, createUser, PASSWORD } from './support/factories';
import { createTestApp, TestApp } from './support/app';

describe('archive and restore', () => {
  let ctx: TestApp;
  let http: INestApplication;
  let owner: { id: string; email: string };
  let editor: { id: string; email: string };
  let viewer: { id: string; email: string };
  const tokens: Record<string, string> = {};
  const api = () => request(http.getHttpServer());
  const as = (user: { id: string }) => ({ Authorization: `Bearer ${tokens[user.id]}` });

  beforeAll(async () => {
    ctx = await createTestApp();
    http = ctx.app;
    owner = await createUser(ctx.prisma);
    editor = await createUser(ctx.prisma);
    viewer = await createUser(ctx.prisma);
    for (const user of [owner, editor, viewer]) {
      const response = await api().post('/api/auth/login').send({ email: user.email, password: PASSWORD });
      tokens[user.id] = response.body.accessToken;
    }
  });
  afterAll(() => ctx.close());

  async function setup(wipLimit?: number) {
    const board = await createBoard(ctx.prisma, [
      { userId: owner.id, role: BoardRole.OWNER },
      { userId: editor.id, role: BoardRole.EDITOR },
      { userId: viewer.id, role: BoardRole.VIEWER },
    ]);
    const first = await ctx.prisma.column.create({
      data: { boardId: board.id, name: 'First', position: 'F', wipLimit: wipLimit ?? null },
    });
    const second = await ctx.prisma.column.create({ data: { boardId: board.id, name: 'Second', position: 'S' } });
    return { boardId: board.id, first: first.id, second: second.id };
  }

  const create = async (env: { boardId: string }, columnId: string, title: string) =>
    (await api().post(`/api/boards/${env.boardId}/cards`).set(as(editor)).send({ title, columnId }).expect(201))
      .body as { id: string; position: string };
  const archive = (id: string, user = editor) => api().post(`/api/cards/${id}/archive`).set(as(user));
  const restore = (id: string, user = editor) => api().post(`/api/cards/${id}/restore`).set(as(user));
  const titles = async (columnId: string) =>
    (
      (await api().get(`/api/columns/${columnId}/cards`).set(as(viewer)).expect(200)).body.items as { title: string }[]
    ).map((item) => item.title);

  it('hides an archived card from the column and the search and frees its WIP slot', async () => {
    const env = await setup(2);
    const a = await create(env, env.first, 'A');
    await create(env, env.first, 'B');
    expect((await archive(a.id).expect(200)).body.archivedAt).not.toBeNull();
    expect(await titles(env.first)).toEqual(['B']);
    expect((await ctx.prisma.column.findUniqueOrThrow({ where: { id: env.first } })).cardCount).toBe(1);
    await create(env, env.first, 'C');
    const hidden = await api().get(`/api/boards/${env.boardId}/cards/search`).set(as(viewer)).expect(200);
    expect(hidden.body.items.map((item: { card: { title: string } }) => item.card.title).sort()).toEqual(['B', 'C']);
    const shown = await api()
      .get(`/api/boards/${env.boardId}/cards/search`)
      .query({ archived: 'true' })
      .set(as(viewer))
      .expect(200);
    expect(shown.body.items.map((item: { card: { title: string } }) => item.card.title).sort()).toEqual([
      'A',
      'B',
      'C',
    ]);
  });

  it('restores a card to the end of its column', async () => {
    const env = await setup();
    const a = await create(env, env.first, 'A');
    await create(env, env.first, 'B');
    await archive(a.id).expect(200);
    await create(env, env.first, 'C');
    const restored = await restore(a.id).expect(200);
    expect(restored.body).toMatchObject({ archivedAt: null, columnId: env.first });
    expect(await titles(env.first)).toEqual(['B', 'C', 'A']);
    const history = await api().get(`/api/cards/${a.id}/activity`).set(as(viewer)).expect(200);
    expect(history.body.items.map((item: { kind: string }) => item.kind).slice(0, 2)).toEqual(['restored', 'archived']);
  });

  it('restores into the first column when the original column was deleted', async () => {
    const env = await setup();
    const a = await create(env, env.second, 'Orphan');
    await archive(a.id).expect(200);
    await api().delete(`/api/columns/${env.second}`).set(as(owner)).expect(204);
    const restored = await restore(a.id).expect(200);
    expect(restored.body.columnId).toBe(env.first);
  });

  it('refuses to restore into a full column and says why', async () => {
    const env = await setup(1);
    const a = await create(env, env.first, 'Archived');
    await archive(a.id).expect(200);
    await create(env, env.first, 'Occupant');
    const refused = await restore(a.id).expect(409);
    expect(refused.body.code).toBe('WIP_LIMIT_REACHED');
    expect((await ctx.prisma.card.findUniqueOrThrow({ where: { id: a.id } })).archivedAt).not.toBeNull();
  });

  it('rejects archiving twice, restoring an active card and moving an archived card', async () => {
    const env = await setup();
    const a = await create(env, env.first, 'A');
    expect((await restore(a.id).expect(422)).body.code).toBe('NOT_ARCHIVED');
    await archive(a.id).expect(200);
    expect((await archive(a.id).expect(422)).body.code).toBe('ALREADY_ARCHIVED');
    await api().post(`/api/cards/${a.id}/move`).set(as(editor)).send({ columnId: env.second }).expect(422);
  });

  it('keeps creating and moving cards after archived ones, with no position clash', async () => {
    const env = await setup();
    const cards: { id: string }[] = [];
    for (let index = 0; index < 6; index += 1) cards.push(await create(env, env.first, `c${index}`));
    for (const card of cards.slice(3)) await archive(card.id).expect(200);
    for (let index = 0; index < 4; index += 1) await create(env, env.first, `n${index}`);
    await api()
      .post(`/api/cards/${cards[0]!.id}/move`)
      .set(as(editor))
      .send({ columnId: env.first, afterId: null })
      .expect(200);
    for (const card of cards.slice(3)) await restore(card.id).expect(200);
    expect((await titles(env.first)).length).toBe(10);
  });

  it('lets many cards be archived and restored in parallel without losing the count', async () => {
    const env = await setup();
    const cards = await Promise.all(Array.from({ length: 12 }, (_, index) => create(env, env.first, `p${index}`)));
    await Promise.all(cards.map((card) => archive(card.id)));
    expect((await ctx.prisma.column.findUniqueOrThrow({ where: { id: env.first } })).cardCount).toBe(0);
    const restored = await Promise.all(cards.map((card) => restore(card.id)));
    expect(restored.every((response) => response.status === 200)).toBe(true);
    expect((await ctx.prisma.column.findUniqueOrThrow({ where: { id: env.first } })).cardCount).toBe(12);
  });

  it('forbids viewers', async () => {
    const env = await setup();
    const a = await create(env, env.first, 'A');
    await archive(a.id, viewer).expect(403);
    await restore(a.id, viewer).expect(403);
  });
});
