import { INestApplication } from '@nestjs/common';
import { BoardRole } from '@prisma/client';
import request from 'supertest';
import { createBoard, createUser, PASSWORD } from './support/factories';
import { createTestApp, TestApp } from './support/app';

describe('card dependencies', () => {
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

  let counter = 0;
  async function setup() {
    const board = await createBoard(ctx.prisma, [
      { userId: owner.id, role: BoardRole.OWNER },
      { userId: editor.id, role: BoardRole.EDITOR },
      { userId: viewer.id, role: BoardRole.VIEWER },
    ]);
    const todo = await ctx.prisma.column.create({ data: { boardId: board.id, name: 'Todo', position: 'M' } });
    const done = await ctx.prisma.column.create({
      data: { boardId: board.id, name: 'Done', position: 'T', isDone: true },
    });
    return { boardId: board.id, todo: todo.id, done: done.id };
  }

  async function card(env: { boardId: string; todo: string }, title: string) {
    counter += 1;
    const created = await ctx.prisma.card.create({
      data: { boardId: env.boardId, columnId: env.todo, title, position: `p${String(counter).padStart(6, '0')}` },
    });
    return created.id;
  }

  const block = (blockerId: string, blockedId: string, user = editor) =>
    api().post(`/api/cards/${blockerId}/blocks`).set(as(user)).send({ blockedId });

  it('links two cards and shows both sides with counts on the cards', async () => {
    const env = await setup();
    const [a, b] = [await card(env, 'A'), await card(env, 'B')];
    const response = await block(a, b).expect(200);
    expect(response.body.blocks.map((item: { title: string }) => item.title)).toEqual(['B']);
    const blocked = await api().get(`/api/cards/${b}/dependencies`).set(as(viewer)).expect(200);
    expect(blocked.body.blockedBy.map((item: { title: string }) => item.title)).toEqual(['A']);
    expect((await api().get(`/api/cards/${b}`).set(as(viewer)).expect(200)).body).toMatchObject({
      openBlockers: 1,
      blocks: 0,
    });
    expect((await api().get(`/api/cards/${a}`).set(as(viewer)).expect(200)).body).toMatchObject({
      openBlockers: 0,
      blocks: 1,
    });
    const column = await api().get(`/api/columns/${env.todo}/cards`).set(as(viewer)).expect(200);
    expect(column.body.items.find((item: { id: string }) => item.id === b)).toMatchObject({ openBlockers: 1 });
  });

  it('is idempotent and rejects self links and cards of another board', async () => {
    const env = await setup();
    const other = await setup();
    const [a, b, foreign] = [await card(env, 'A'), await card(env, 'B'), await card(other, 'X')];
    await block(a, b).expect(200);
    await block(a, b).expect(200);
    expect(await ctx.prisma.cardDependency.count({ where: { blockerId: a } })).toBe(1);
    expect((await block(a, a).expect(422)).body.code).toBe('DEPENDENCY_SELF');
    expect((await block(a, foreign).expect(422)).body.code).toBe('REFERENCE_INVALID');
  });

  it('rejects a direct cycle and names the cards', async () => {
    const env = await setup();
    const [a, b] = [await card(env, 'Alpha'), await card(env, 'Beta')];
    await block(a, b).expect(200);
    const response = await block(b, a).expect(422);
    expect(response.body.code).toBe('DEPENDENCY_CYCLE');
    expect(response.body.details.path.map((item: { title: string }) => item.title)).toEqual(['Beta', 'Alpha', 'Beta']);
    expect(response.body.message).toContain('"Alpha"');
  });

  it('rejects a long cycle through seven cards and reports the whole path', async () => {
    const env = await setup();
    const ids: string[] = [];
    for (let index = 0; index < 7; index += 1) ids.push(await card(env, `Card ${index}`));
    for (let index = 0; index < 6; index += 1) await block(ids[index]!, ids[index + 1]!).expect(200);
    const response = await block(ids[6]!, ids[0]!).expect(422);
    expect(response.body.code).toBe('DEPENDENCY_CYCLE');
    const titles = response.body.details.path.map((item: { title: string }) => item.title);
    expect(titles).toEqual(['Card 6', 'Card 0', 'Card 1', 'Card 2', 'Card 3', 'Card 4', 'Card 5', 'Card 6']);
    expect(await ctx.prisma.cardDependency.count({ where: { boardId: env.boardId } })).toBe(6);
  });

  it('still allows a diamond, which is not a cycle', async () => {
    const env = await setup();
    const [a, b, c, d] = [await card(env, 'A'), await card(env, 'B'), await card(env, 'C'), await card(env, 'D')];
    await block(a, b).expect(200);
    await block(a, c).expect(200);
    await block(b, d).expect(200);
    await block(c, d).expect(200);
    await block(a, d).expect(200);
  });

  it('never lets concurrent requests build a cycle together', async () => {
    const env = await setup();
    const [a, b, c] = [await card(env, 'A'), await card(env, 'B'), await card(env, 'C')];
    for (let round = 0; round < 5; round += 1) {
      await ctx.prisma.cardDependency.deleteMany({ where: { boardId: env.boardId } });
      const results = await Promise.all([block(a, b), block(b, c), block(c, a)]);
      const created = results.filter((response) => response.status === 200).length;
      const rejected = results.filter((response) => response.status === 422).length;
      expect(created).toBe(2);
      expect(rejected).toBe(1);
      expect(await ctx.prisma.cardDependency.count({ where: { boardId: env.boardId } })).toBe(2);
    }
    await ctx.prisma.cardDependency.deleteMany({ where: { boardId: env.boardId } });
    const pair = await Promise.all([block(a, b), block(b, a)]);
    expect(pair.map((response) => response.status).sort()).toEqual([200, 422]);
  });

  it('keeps a card out of a completing column until its blockers are done', async () => {
    const env = await setup();
    const [blocker, blocked] = [await card(env, 'Blocker'), await card(env, 'Blocked')];
    await block(blocker, blocked).expect(200);
    const refused = await api()
      .post(`/api/cards/${blocked}/move`)
      .set(as(editor))
      .send({ columnId: env.done })
      .expect(422);
    expect(refused.body.code).toBe('BLOCKED_BY_OPEN_CARDS');
    expect(refused.body.details.blockers).toEqual([{ id: blocker, title: 'Blocker' }]);

    await api().post(`/api/cards/${blocker}/move`).set(as(editor)).send({ columnId: env.done }).expect(200);
    expect((await api().get(`/api/cards/${blocked}`).set(as(viewer)).expect(200)).body.openBlockers).toBe(0);
    await api().post(`/api/cards/${blocked}/move`).set(as(editor)).send({ columnId: env.done }).expect(200);
  });

  it('ignores archived blockers and allows moves between ordinary columns', async () => {
    const env = await setup();
    const [blocker, blocked] = [await card(env, 'Blocker'), await card(env, 'Blocked')];
    await block(blocker, blocked).expect(200);
    const second = await ctx.prisma.column.create({ data: { boardId: env.boardId, name: 'Doing', position: 'P' } });
    await api().post(`/api/cards/${blocked}/move`).set(as(editor)).send({ columnId: second.id }).expect(200);
    await ctx.prisma.card.update({ where: { id: blocker }, data: { archivedAt: new Date() } });
    await api().post(`/api/cards/${blocked}/move`).set(as(editor)).send({ columnId: env.done }).expect(200);
  });

  it('removes a link and records it in the history of both cards', async () => {
    const env = await setup();
    const [a, b] = [await card(env, 'A'), await card(env, 'B')];
    await block(a, b).expect(200);
    await api().delete(`/api/cards/${a}/blocks/${b}`).set(as(editor)).expect(204);
    await api().delete(`/api/cards/${a}/blocks/${b}`).set(as(editor)).expect(404);
    const history = await api().get(`/api/cards/${b}/activity`).set(as(viewer)).expect(200);
    expect(history.body.items.map((item: { kind: string }) => item.kind)).toEqual(['dependency', 'dependency']);
    expect((await api().get(`/api/cards/${b}`).set(as(viewer)).expect(200)).body.openBlockers).toBe(0);
  });

  it('deletes links together with a card', async () => {
    const env = await setup();
    const [a, b] = [await card(env, 'A'), await card(env, 'B')];
    await block(a, b).expect(200);
    await api().delete(`/api/cards/${a}`).set(as(editor)).expect(204);
    expect((await api().get(`/api/cards/${b}`).set(as(viewer)).expect(200)).body.openBlockers).toBe(0);
  });

  it('forbids viewers from changing links', async () => {
    const env = await setup();
    const [a, b] = [await card(env, 'A'), await card(env, 'B')];
    await block(a, b, viewer).expect(403);
    await block(a, b).expect(200);
    await api().delete(`/api/cards/${a}/blocks/${b}`).set(as(viewer)).expect(403);
  });

  it('filters search by blocked state and counts both values', async () => {
    const env = await setup();
    const [a, b, c] = [await card(env, 'A'), await card(env, 'B'), await card(env, 'C')];
    await block(a, b).expect(200);
    const search = (query: Record<string, string>) =>
      api().get(`/api/boards/${env.boardId}/cards/search`).query(query).set(as(viewer)).expect(200);
    const titles = (body: { items: { card: { title: string } }[] }) => body.items.map((item) => item.card.title).sort();

    expect(titles((await search({ blocked: 'yes' })).body)).toEqual(['B']);
    expect(titles((await search({ blocked: 'no' })).body)).toEqual(['A', 'C']);
    expect(titles((await search({ blocked: 'yes,no' })).body)).toEqual(['A', 'B', 'C']);
    const facets = (await search({ blocked: 'yes' })).body.facets.blocked as { value: string; count: number }[];
    expect(facets).toEqual([
      { value: 'yes', count: 1 },
      { value: 'no', count: 2 },
    ]);

    await api().post(`/api/cards/${a}/move`).set(as(editor)).send({ columnId: env.done }).expect(200);
    expect(titles((await search({ blocked: 'yes' })).body)).toEqual([]);
    expect(await ctx.prisma.card.count({ where: { id: c } })).toBe(1);
  });
});
