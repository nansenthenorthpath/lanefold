import { INestApplication } from '@nestjs/common';
import { BoardRole } from '@prisma/client';
import request from 'supertest';
import { createBoard, createUser, PASSWORD } from './support/factories';
import { createTestApp, TestApp } from './support/app';

describe('checklist', () => {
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

  async function setup() {
    const board = await createBoard(ctx.prisma, [
      { userId: owner.id, role: BoardRole.OWNER },
      { userId: editor.id, role: BoardRole.EDITOR },
      { userId: viewer.id, role: BoardRole.VIEWER },
    ]);
    const column = await ctx.prisma.column.create({ data: { boardId: board.id, name: 'Todo', position: 'M' } });
    const card = await ctx.prisma.card.create({
      data: { boardId: board.id, columnId: column.id, title: 'With list', position: 'a1' },
    });
    return { boardId: board.id, cardId: card.id, columnId: column.id };
  }

  const add = (cardId: string, body: Record<string, unknown>, user = editor) =>
    api().post(`/api/cards/${cardId}/checklist`).set(as(user)).send(body);
  const texts = async (cardId: string) =>
    (
      (await api().get(`/api/cards/${cardId}/checklist`).set(as(viewer)).expect(200)).body.items as { text: string }[]
    ).map((item) => item.text);

  it('adds items at the end, at the start and after another item', async () => {
    const { cardId } = await setup();
    const a = (await add(cardId, { text: ' A ' }).expect(201)).body;
    await add(cardId, { text: 'B' }).expect(201);
    await add(cardId, { text: 'First', afterId: null }).expect(201);
    await add(cardId, { text: 'After A', afterId: a.id }).expect(201);
    expect(await texts(cardId)).toEqual(['First', 'A', 'After A', 'B']);
  });

  it('checks, renames and reorders items and keeps the counters on the card exact', async () => {
    const { cardId } = await setup();
    const [one, two, three] = [
      (await add(cardId, { text: 'One' }).expect(201)).body,
      (await add(cardId, { text: 'Two' }).expect(201)).body,
      (await add(cardId, { text: 'Three' }).expect(201)).body,
    ];
    let card = (await api().get(`/api/cards/${cardId}`).set(as(viewer)).expect(200)).body;
    expect([card.checklistDone, card.checklistTotal]).toEqual([0, 3]);

    await api().patch(`/api/checklist-items/${one.id}`).set(as(editor)).send({ done: true }).expect(200);
    await api()
      .patch(`/api/checklist-items/${two.id}`)
      .set(as(editor))
      .send({ done: true, text: 'Second' })
      .expect(200);
    card = (await api().get(`/api/cards/${cardId}`).set(as(viewer)).expect(200)).body;
    expect([card.checklistDone, card.checklistTotal]).toEqual([2, 3]);

    await api().patch(`/api/checklist-items/${three.id}`).set(as(editor)).send({ afterId: null }).expect(200);
    expect(await texts(cardId)).toEqual(['Three', 'One', 'Second']);

    await api().patch(`/api/checklist-items/${one.id}`).set(as(editor)).send({ done: false }).expect(200);
    await api().delete(`/api/checklist-items/${two.id}`).set(as(editor)).expect(204);
    card = (await api().get(`/api/cards/${cardId}`).set(as(viewer)).expect(200)).body;
    expect([card.checklistDone, card.checklistTotal]).toEqual([0, 2]);
  });

  it('writes a history entry for each change that matters', async () => {
    const { cardId } = await setup();
    const item = (await add(cardId, { text: 'Task' }).expect(201)).body;
    await api().patch(`/api/checklist-items/${item.id}`).set(as(editor)).send({ done: true }).expect(200);
    await api().patch(`/api/checklist-items/${item.id}`).set(as(editor)).send({ text: 'Task 2' }).expect(200);
    await api().delete(`/api/checklist-items/${item.id}`).set(as(editor)).expect(204);
    const history = (await api().get(`/api/cards/${cardId}/activity`).set(as(viewer)).expect(200)).body.items as {
      kind: string;
      changes: { action: string };
    }[];
    expect(history.filter((entry) => entry.kind === 'checklist').map((entry) => entry.changes.action)).toEqual([
      'removed',
      'renamed',
      'checked',
      'added',
    ]);
  });

  it('refuses blank text, a foreign reference and a 101st item', async () => {
    const { cardId } = await setup();
    const other = await setup();
    await add(cardId, { text: '   ' }).expect(400);
    const foreign = (await add(other.cardId, { text: 'x' }).expect(201)).body;
    expect((await add(cardId, { text: 'y', afterId: foreign.id }).expect(422)).body.code).toBe('REFERENCE_INVALID');
    const owning = await ctx.prisma.card.findUniqueOrThrow({ where: { id: cardId } });
    for (let index = 0; index < 100; index += 1) {
      await ctx.prisma.checklistItem.create({
        data: { cardId, boardId: owning.boardId, text: `i${index}`, position: `p${String(index).padStart(4, '0')}` },
      });
    }
    expect((await add(cardId, { text: 'one too many' }).expect(422)).body.code).toBe('CHECKLIST_FULL');
  });

  it('keeps positions unique when many items are added at once', async () => {
    const { cardId } = await setup();
    const results = await Promise.all(Array.from({ length: 25 }, (_, index) => add(cardId, { text: `item ${index}` })));
    expect(results.every((response) => response.status === 201)).toBe(true);
    const items = await ctx.prisma.checklistItem.findMany({ where: { cardId }, orderBy: { position: 'asc' } });
    expect(new Set(items.map((item) => item.position)).size).toBe(25);
    const card = await ctx.prisma.card.findUniqueOrThrow({ where: { id: cardId } });
    expect(card.checklistTotal).toBe(25);
  });

  it('survives many insertions in the same spot', async () => {
    const { cardId } = await setup();
    const first = (await add(cardId, { text: 'anchor' }).expect(201)).body;
    await add(cardId, { text: 'tail' }).expect(201);
    for (let index = 0; index < 40; index += 1) await add(cardId, { text: `n${index}`, afterId: first.id }).expect(201);
    const all = await texts(cardId);
    expect(all[0]).toBe('anchor');
    expect(all.at(-1)).toBe('tail');
    expect(all).toHaveLength(42);
  });

  it('forbids viewers from changing the list and lets them read it', async () => {
    const { cardId } = await setup();
    const item = (await add(cardId, { text: 'x' }).expect(201)).body;
    await add(cardId, { text: 'nope' }, viewer).expect(403);
    await api().patch(`/api/checklist-items/${item.id}`).set(as(viewer)).send({ done: true }).expect(403);
    await api().delete(`/api/checklist-items/${item.id}`).set(as(viewer)).expect(403);
    await api().get(`/api/cards/${cardId}/checklist`).set(as(viewer)).expect(200);
  });

  it('filters the search by an unfinished checklist', async () => {
    const env = await setup();
    const done = await ctx.prisma.card.create({
      data: { boardId: env.boardId, columnId: env.columnId, title: 'All checked', position: 'a2' },
    });
    await ctx.prisma.card.create({
      data: { boardId: env.boardId, columnId: env.columnId, title: 'No list', position: 'a3' },
    });
    const item = (await add(done.id, { text: 'only' }).expect(201)).body;
    await api().patch(`/api/checklist-items/${item.id}`).set(as(editor)).send({ done: true }).expect(200);
    await add(env.cardId, { text: 'open' }).expect(201);
    const result = await api()
      .get(`/api/boards/${env.boardId}/cards/search`)
      .query({ checklist: 'open' })
      .set(as(viewer))
      .expect(200);
    expect(result.body.items.map((entry: { card: { title: string } }) => entry.card.title)).toEqual(['With list']);
  });

  it('deletes the items with the card', async () => {
    const { cardId } = await setup();
    await add(cardId, { text: 'gone soon' }).expect(201);
    await api().delete(`/api/cards/${cardId}`).set(as(editor)).expect(204);
    expect(await ctx.prisma.checklistItem.count({ where: { cardId } })).toBe(0);
  });
});
