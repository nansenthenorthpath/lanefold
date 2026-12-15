import { INestApplication } from '@nestjs/common';
import { BoardRole } from '@prisma/client';
import request from 'supertest';
import { createBoard, createUser, PASSWORD } from './support/factories';
import { createTestApp, TestApp } from './support/app';

describe('saved filters', () => {
  let ctx: TestApp;
  let http: INestApplication;
  let owner: { id: string; email: string };
  let viewer: { id: string; email: string };
  let outsider: { id: string; email: string };
  const tokens: Record<string, string> = {};
  const api = () => request(http.getHttpServer());
  const as = (user: { id: string }) => ({ Authorization: `Bearer ${tokens[user.id]}` });

  beforeAll(async () => {
    ctx = await createTestApp();
    http = ctx.app;
    owner = await createUser(ctx.prisma);
    viewer = await createUser(ctx.prisma);
    outsider = await createUser(ctx.prisma);
    for (const user of [owner, viewer, outsider]) {
      const response = await api().post('/api/auth/login').send({ email: user.email, password: PASSWORD });
      tokens[user.id] = response.body.accessToken;
    }
  });

  afterAll(() => ctx.close());

  async function board() {
    return createBoard(ctx.prisma, [
      { userId: owner.id, role: BoardRole.OWNER },
      { userId: viewer.id, role: BoardRole.VIEWER },
    ]);
  }

  const save = (
    boardId: string,
    user: { id: string },
    name: string,
    query: Record<string, unknown> = { priority: 'HIGH' },
  ) => api().post(`/api/boards/${boardId}/saved-filters`).set(as(user)).send({ name, query });

  it('saves, lists, renames, updates and deletes a filter', async () => {
    const { id: boardId } = await board();
    const created = await save(boardId, owner, '  Urgent work ', { priority: 'URGENT,HIGH', q: 'login' }).expect(201);
    expect(created.body).toMatchObject({
      boardId,
      name: 'Urgent work',
      query: { priority: 'URGENT,HIGH', q: 'login' },
    });

    const listed = await api().get(`/api/boards/${boardId}/saved-filters`).set(as(owner)).expect(200);
    expect(listed.body).toHaveLength(1);

    const renamed = await api()
      .patch(`/api/saved-filters/${created.body.id}`)
      .set(as(owner))
      .send({ name: 'Urgent', query: { 'cf.severity': 'high', 'cf.points.min': '3' } })
      .expect(200);
    expect(renamed.body).toMatchObject({ name: 'Urgent', query: { 'cf.severity': 'high', 'cf.points.min': '3' } });

    await api().delete(`/api/saved-filters/${created.body.id}`).set(as(owner)).expect(204);
    const after = await api().get(`/api/boards/${boardId}/saved-filters`).set(as(owner)).expect(200);
    expect(after.body).toEqual([]);
    await api().delete(`/api/saved-filters/${created.body.id}`).set(as(owner)).expect(404);
  });

  it('keeps filters private to the user and the board', async () => {
    const first = await board();
    const second = await board();
    const mine = await save(first.id, owner, 'Mine').expect(201);
    const theirs = await save(first.id, viewer, 'Theirs', { archived: 'true' }).expect(201);

    const ownerList = await api().get(`/api/boards/${first.id}/saved-filters`).set(as(owner)).expect(200);
    expect(ownerList.body.map((item: { name: string }) => item.name)).toEqual(['Mine']);
    const viewerList = await api().get(`/api/boards/${first.id}/saved-filters`).set(as(viewer)).expect(200);
    expect(viewerList.body.map((item: { name: string }) => item.name)).toEqual(['Theirs']);
    const elsewhere = await api().get(`/api/boards/${second.id}/saved-filters`).set(as(owner)).expect(200);
    expect(elsewhere.body).toEqual([]);

    await api().patch(`/api/saved-filters/${mine.body.id}`).set(as(viewer)).send({ name: 'Hijack' }).expect(404);
    await api().delete(`/api/saved-filters/${mine.body.id}`).set(as(viewer)).expect(404);
    const stored = await ctx.prisma.savedFilter.findUniqueOrThrow({ where: { id: mine.body.id } });
    expect(stored.name).toBe('Mine');
    expect(theirs.body.name).toBe('Theirs');
  });

  it('refuses people who cannot read the board', async () => {
    const { id: boardId } = await board();
    await save(boardId, outsider, 'Sneaky').expect(403);
    await api().get(`/api/boards/${boardId}/saved-filters`).set(as(outsider)).expect(403);
    await api().get(`/api/boards/${boardId}/saved-filters`).expect(401);
  });

  it('rejects a duplicate name but allows the same name for another user', async () => {
    const { id: boardId } = await board();
    await save(boardId, owner, 'Same').expect(201);
    const clash = await save(boardId, owner, 'Same').expect(409);
    expect(clash.body.code).toBe('SAVED_FILTER_NAME_TAKEN');
    await save(boardId, viewer, 'Same').expect(201);
    const other = await save(boardId, owner, 'Other').expect(201);
    await api().patch(`/api/saved-filters/${other.body.id}`).set(as(owner)).send({ name: 'Same' }).expect(409);
  });

  it.each([
    ['an empty name', { name: '   ', query: { q: 'x' } }],
    ['a name that is too long', { name: 'x'.repeat(61), query: { q: 'x' } }],
    ['an empty query', { name: 'A', query: {} }],
    ['an unknown parameter', { name: 'A', query: { admin: 'true' } }],
    ['a non-text value', { name: 'A', query: { q: ['a'] } }],
    ['an empty value', { name: 'A', query: { q: '' } }],
    ['a value that is too long', { name: 'A', query: { q: 'x'.repeat(501) } }],
    ['a bad custom field key', { name: 'A', query: { 'cf.bad key': 'x' } }],
    ['a query that is not an object', { name: 'A', query: 'priority=HIGH' }],
  ])('validates input: %s', async (_label, body) => {
    const { id: boardId } = await board();
    const response = await api().post(`/api/boards/${boardId}/saved-filters`).set(as(owner)).send(body);
    expect(response.status).toBe(400);
  });

  it('limits how many filters one user keeps per board', async () => {
    const { id: boardId } = await board();
    await ctx.prisma.savedFilter.createMany({
      data: Array.from({ length: 30 }, (_, index) => ({
        boardId,
        userId: owner.id,
        name: `Filter ${index}`,
        query: { q: 'x' },
      })),
    });
    const refused = await save(boardId, owner, 'One too many').expect(422);
    expect(refused.body.code).toBe('SAVED_FILTER_LIMIT');
    await save(boardId, viewer, 'Fine').expect(201);
  });

  it('removes filters together with the board', async () => {
    const { id: boardId } = await board();
    await save(boardId, owner, 'Gone soon').expect(201);
    await ctx.prisma.board.delete({ where: { id: boardId } });
    expect(await ctx.prisma.savedFilter.count({ where: { boardId } })).toBe(0);
  });
});
