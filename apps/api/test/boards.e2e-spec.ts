import { INestApplication } from '@nestjs/common';
import { BoardRole } from '@prisma/client';
import request from 'supertest';
import { createBoard, createUser, PASSWORD } from './support/factories';
import { createTestApp, TestApp } from './support/app';

describe('boards, members and columns', () => {
  let ctx: TestApp;
  let http: INestApplication;
  let owner: { id: string; email: string };
  let editor: { id: string; email: string };
  let viewer: { id: string; email: string };
  let outsider: { id: string; email: string };
  const headers: Record<string, { Authorization: string }> = {};

  const api = () => request(http.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
    http = ctx.app;
    owner = await createUser(ctx.prisma);
    editor = await createUser(ctx.prisma);
    viewer = await createUser(ctx.prisma);
    outsider = await createUser(ctx.prisma);
    for (const user of [owner, editor, viewer, outsider]) {
      const response = await api().post('/api/auth/login').send({ email: user.email, password: PASSWORD });
      headers[user.id] = { Authorization: `Bearer ${response.body.accessToken}` };
    }
  });

  afterAll(() => ctx.close());

  const as = (user: { id: string }) => headers[user.id] as { Authorization: string };

  async function newBoard() {
    const board = await createBoard(ctx.prisma, [
      { userId: owner.id, role: BoardRole.OWNER },
      { userId: editor.id, role: BoardRole.EDITOR },
      { userId: viewer.id, role: BoardRole.VIEWER },
    ]);
    return board.id;
  }

  async function addColumn(boardId: string, body: Record<string, unknown>) {
    const response = await api().post(`/api/boards/${boardId}/columns`).set(as(owner)).send(body).expect(201);
    return response.body as { id: string; position: string; name: string };
  }

  describe('boards', () => {
    it('creates a board with default columns and makes the creator the owner', async () => {
      const created = await api().post('/api/boards').set(as(outsider)).send({ name: '  Launch  ' }).expect(201);
      expect(created.body).toMatchObject({ name: 'Launch', role: 'OWNER', memberCount: 1 });
      const detail = await api().get(`/api/boards/${created.body.id}`).set(as(outsider)).expect(200);
      expect(detail.body.columns.map((column: { name: string }) => column.name)).toEqual([
        'To do',
        'In progress',
        'Done',
      ]);
      expect(detail.body.columns[2].isDone).toBe(true);
    });

    it('lists only boards the user belongs to', async () => {
      const boardId = await newBoard();
      const mine = await api().get('/api/boards').set(as(viewer)).expect(200);
      expect(mine.body.map((board: { id: string }) => board.id)).toContain(boardId);
      const theirs = await api().get('/api/boards').set(as(outsider)).expect(200);
      expect(theirs.body.map((board: { id: string }) => board.id)).not.toContain(boardId);
    });

    it('rejects an empty name', async () => {
      const response = await api().post('/api/boards').set(as(owner)).send({ name: '   ' }).expect(400);
      expect(response.body.code).toBe('VALIDATION_FAILED');
    });

    it('lets only the owner rename and delete', async () => {
      const boardId = await newBoard();
      await api().patch(`/api/boards/${boardId}`).set(as(editor)).send({ name: 'x' }).expect(403);
      await api().patch(`/api/boards/${boardId}`).set(as(owner)).send({ name: 'Renamed' }).expect(204);
      await api().delete(`/api/boards/${boardId}`).set(as(editor)).expect(403);
      await api().delete(`/api/boards/${boardId}`).set(as(owner)).expect(204);
      await api().get(`/api/boards/${boardId}`).set(as(owner)).expect(404);
    });
  });

  describe('members', () => {
    it('adds, changes and removes a member', async () => {
      const boardId = await newBoard();
      const added = await api()
        .post(`/api/boards/${boardId}/members`)
        .set(as(owner))
        .send({ email: outsider.email.toUpperCase(), role: 'VIEWER' })
        .expect(201);
      expect(added.body.role).toBe('VIEWER');
      await api().get(`/api/boards/${boardId}`).set(as(outsider)).expect(200);
      await api()
        .patch(`/api/boards/${boardId}/members/${outsider.id}`)
        .set(as(owner))
        .send({ role: 'EDITOR' })
        .expect(200);
      await api().delete(`/api/boards/${boardId}/members/${outsider.id}`).set(as(owner)).expect(204);
      await api().get(`/api/boards/${boardId}`).set(as(outsider)).expect(403);
    });

    it('refuses to add an unknown e-mail or a duplicate member', async () => {
      const boardId = await newBoard();
      const unknown = await api()
        .post(`/api/boards/${boardId}/members`)
        .set(as(owner))
        .send({ email: 'ghost@lanefold.test', role: 'EDITOR' })
        .expect(404);
      expect(unknown.body.code).toBe('USER_NOT_FOUND');
      await api()
        .post(`/api/boards/${boardId}/members`)
        .set(as(owner))
        .send({ email: editor.email, role: 'EDITOR' })
        .expect(409);
    });

    it('never lets the owner role be changed or removed', async () => {
      const boardId = await newBoard();
      const changed = await api()
        .patch(`/api/boards/${boardId}/members/${owner.id}`)
        .set(as(owner))
        .send({ role: 'VIEWER' })
        .expect(422);
      expect(changed.body.code).toBe('OWNER_IMMUTABLE');
      await api().delete(`/api/boards/${boardId}/members/${owner.id}`).set(as(owner)).expect(422);
    });

    it('does not let an editor manage members', async () => {
      const boardId = await newBoard();
      await api()
        .post(`/api/boards/${boardId}/members`)
        .set(as(editor))
        .send({ email: outsider.email, role: 'VIEWER' })
        .expect(403);
    });
  });

  describe('columns', () => {
    it('appends columns in order and inserts after a given column', async () => {
      const boardId = await newBoard();
      const first = await addColumn(boardId, { name: 'A' });
      const second = await addColumn(boardId, { name: 'B' });
      const between = await addColumn(boardId, { name: 'Between', afterId: first.id });
      const atStart = await addColumn(boardId, { name: 'Start', afterId: null });
      const detail = await api().get(`/api/boards/${boardId}`).set(as(viewer)).expect(200);
      expect(detail.body.columns.map((column: { name: string }) => column.name)).toEqual([
        'Start',
        'A',
        'Between',
        'B',
      ]);
      expect(second.position > between.position).toBe(true);
      expect(atStart.position < first.position).toBe(true);
    });

    it('reorders a column with afterId', async () => {
      const boardId = await newBoard();
      const first = await addColumn(boardId, { name: 'A' });
      await addColumn(boardId, { name: 'B' });
      const third = await addColumn(boardId, { name: 'C' });
      await api().patch(`/api/columns/${first.id}`).set(as(editor)).send({ afterId: third.id }).expect(200);
      const detail = await api().get(`/api/boards/${boardId}`).set(as(viewer)).expect(200);
      expect(detail.body.columns.map((column: { name: string }) => column.name)).toEqual(['B', 'C', 'A']);
    });

    it('rejects an afterId from another board', async () => {
      const boardId = await newBoard();
      const otherBoard = await newBoard();
      const foreign = await addColumn(otherBoard, { name: 'Foreign' });
      const response = await api()
        .post(`/api/boards/${boardId}/columns`)
        .set(as(owner))
        .send({ name: 'X', afterId: foreign.id })
        .expect(422);
      expect(response.body.code).toBe('REFERENCE_INVALID');
    });

    it('keeps order after many inserts at the same spot', async () => {
      const boardId = await newBoard();
      const anchor = await addColumn(boardId, { name: 'anchor' });
      await addColumn(boardId, { name: 'tail' });
      for (let index = 0; index < 40; index += 1) {
        await addColumn(boardId, { name: `c${index}`, afterId: anchor.id });
      }
      const detail = await api().get(`/api/boards/${boardId}`).set(as(viewer)).expect(200);
      const positions = detail.body.columns.map((column: { position: string }) => column.position);
      expect([...positions].sort()).toEqual(positions);
      expect(new Set(positions).size).toBe(42);
      expect(detail.body.columns[0].name).toBe('anchor');
      expect(detail.body.columns[41].name).toBe('tail');
    });

    it('validates the WIP limit', async () => {
      const boardId = await newBoard();
      await api().post(`/api/boards/${boardId}/columns`).set(as(owner)).send({ name: 'X', wipLimit: 0 }).expect(400);
      const column = await addColumn(boardId, { name: 'Limited', wipLimit: 3 });
      await api().patch(`/api/columns/${column.id}`).set(as(editor)).send({ wipLimit: null }).expect(200);
    });

    it('refuses to lower the limit below the current card count', async () => {
      const boardId = await newBoard();
      const column = await addColumn(boardId, { name: 'Busy' });
      for (let index = 0; index < 3; index += 1) {
        await ctx.prisma.card.create({
          data: { boardId, columnId: column.id, title: `c${index}`, position: `p${index}` },
        });
      }
      const response = await api().patch(`/api/columns/${column.id}`).set(as(owner)).send({ wipLimit: 2 }).expect(422);
      expect(response.body.code).toBe('WIP_LIMIT_BELOW_COUNT');
      await api().patch(`/api/columns/${column.id}`).set(as(owner)).send({ wipLimit: 3 }).expect(200);
    });

    it('refuses to delete a column that still holds cards', async () => {
      const boardId = await newBoard();
      const column = await addColumn(boardId, { name: 'Busy' });
      await ctx.prisma.card.create({ data: { boardId, columnId: column.id, title: 'x', position: 'a' } });
      const response = await api().delete(`/api/columns/${column.id}`).set(as(owner)).expect(422);
      expect(response.body.code).toBe('COLUMN_NOT_EMPTY');
      const empty = await addColumn(boardId, { name: 'Empty' });
      await api().delete(`/api/columns/${empty.id}`).set(as(editor)).expect(204);
    });

    it('lets only the owner mark a column as completing', async () => {
      const boardId = await newBoard();
      await api()
        .post(`/api/boards/${boardId}/columns`)
        .set(as(editor))
        .send({ name: 'Done?', isDone: true })
        .expect(403);
      await api()
        .post(`/api/boards/${boardId}/columns`)
        .set(as(owner))
        .send({ name: 'Done', isDone: true })
        .expect(201);
    });

    it('forbids viewers and outsiders from changing columns', async () => {
      const boardId = await newBoard();
      const column = await addColumn(boardId, { name: 'A' });
      await api().post(`/api/boards/${boardId}/columns`).set(as(viewer)).send({ name: 'X' }).expect(403);
      await api().patch(`/api/columns/${column.id}`).set(as(outsider)).send({ name: 'X' }).expect(403);
      await api().delete(`/api/columns/${column.id}`).set(as(viewer)).expect(403);
    });
  });
});
