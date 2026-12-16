import { INestApplication } from '@nestjs/common';
import { BoardRole } from '@prisma/client';
import request from 'supertest';
import { createBoard, createUser, PASSWORD } from './support/factories';
import { createTestApp, TestApp } from './support/app';

describe('cards', () => {
  let ctx: TestApp;
  let http: INestApplication;
  let owner: { id: string; email: string };
  let editor: { id: string; email: string };
  let viewer: { id: string; email: string };
  let outsider: { id: string; email: string };
  const headers: Record<string, { Authorization: string }> = {};
  const api = () => request(http.getHttpServer());
  const as = (user: { id: string }) => headers[user.id] as { Authorization: string };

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

  async function setup(wipLimit?: number) {
    const board = await createBoard(ctx.prisma, [
      { userId: owner.id, role: BoardRole.OWNER },
      { userId: editor.id, role: BoardRole.EDITOR },
      { userId: viewer.id, role: BoardRole.VIEWER },
    ]);
    const column = await ctx.prisma.column.create({
      data: { boardId: board.id, name: 'To do', position: 'M', wipLimit: wipLimit ?? null },
    });
    const label = await ctx.prisma.label.create({ data: { boardId: board.id, name: 'bug', color: '#dc2626' } });
    return { boardId: board.id, columnId: column.id, labelId: label.id };
  }

  function createCard(boardId: string, columnId: string, body: Record<string, unknown> = {}, user = editor) {
    return api()
      .post(`/api/boards/${boardId}/cards`)
      .set(as(user))
      .send({ title: 'Card', columnId, ...body });
  }

  it('creates a card at the end of the column with defaults', async () => {
    const { boardId, columnId } = await setup();
    const first = await createCard(boardId, columnId, { title: '  First  ' }).expect(201);
    const second = await createCard(boardId, columnId, { title: 'Second' }).expect(201);
    expect(first.body).toMatchObject({ title: 'First', priority: 'MEDIUM', version: 1, columnId, description: '' });
    expect(second.body.position > first.body.position).toBe(true);
    const column = await ctx.prisma.column.findUniqueOrThrow({ where: { id: columnId } });
    expect(column.cardCount).toBe(2);
  });

  it('stores labels, assignee, priority, deadline and custom values', async () => {
    const { boardId, columnId, labelId } = await setup();
    await ctx.prisma.customField.create({ data: { boardId, key: 'points', name: 'Points', type: 'NUMBER' } });
    const response = await createCard(boardId, columnId, {
      labelIds: [labelId],
      assigneeId: viewer.id,
      priority: 'URGENT',
      deadline: '2026-12-31T10:00:00.000Z',
      custom: { points: 8 },
    }).expect(201);
    expect(response.body.labelIds).toEqual([labelId]);
    expect(response.body).toMatchObject({ assigneeId: viewer.id, priority: 'URGENT', custom: { points: 8 } });
  });

  it('rejects an assignee who is not a member, a foreign label and a foreign column', async () => {
    const { boardId, columnId } = await setup();
    const other = await setup();
    expect((await createCard(boardId, columnId, { assigneeId: outsider.id }).expect(422)).body.code).toBe(
      'REFERENCE_INVALID',
    );
    expect((await createCard(boardId, columnId, { labelIds: [other.labelId] }).expect(422)).body.code).toBe(
      'REFERENCE_INVALID',
    );
    expect((await createCard(boardId, other.columnId).expect(422)).body.code).toBe('REFERENCE_INVALID');
  });

  it('rejects invalid input with field details', async () => {
    const { boardId, columnId } = await setup();
    const response = await createCard(boardId, columnId, { title: '', priority: 'HUGE' }).expect(400);
    expect(response.body.code).toBe('VALIDATION_FAILED');
  });

  it('rejects custom values that do not match the field definitions', async () => {
    const { boardId, columnId } = await setup();
    await ctx.prisma.customField.create({ data: { boardId, key: 'points', name: 'Points', type: 'NUMBER' } });
    const response = await createCard(boardId, columnId, { custom: { points: 'many' } }).expect(422);
    expect(response.body.code).toBe('CUSTOM_FIELD_INVALID');
  });

  it('enforces the WIP limit on create', async () => {
    const { boardId, columnId } = await setup(2);
    await createCard(boardId, columnId).expect(201);
    await createCard(boardId, columnId).expect(201);
    const response = await createCard(boardId, columnId).expect(409);
    expect(response.body.code).toBe('WIP_LIMIT_REACHED');
  });

  it('forbids viewers and outsiders from creating cards', async () => {
    const { boardId, columnId } = await setup();
    await createCard(boardId, columnId, {}, viewer).expect(403);
    await createCard(boardId, columnId, {}, outsider).expect(403);
  });

  describe('update and version locking', () => {
    it('updates fields, bumps the version and records the change', async () => {
      const { boardId, columnId } = await setup();
      const created = (await createCard(boardId, columnId).expect(201)).body;
      const updated = await api()
        .patch(`/api/cards/${created.id}`)
        .set(as(editor))
        .send({ version: 1, title: 'Renamed', priority: 'HIGH', description: 'Details' })
        .expect(200);
      expect(updated.body).toMatchObject({ title: 'Renamed', priority: 'HIGH', version: 2 });
      const activity = await api().get(`/api/cards/${created.id}/activity`).set(as(viewer)).expect(200);
      expect(activity.body.items[0]).toMatchObject({ kind: 'updated' });
      expect(activity.body.items[0].changes.title).toEqual({ from: 'Card', to: 'Renamed' });
      expect(activity.body.items[1].kind).toBe('created');
    });

    it('answers 409 with the current card when the version is stale', async () => {
      const { boardId, columnId } = await setup();
      const created = (await createCard(boardId, columnId).expect(201)).body;
      await api().patch(`/api/cards/${created.id}`).set(as(editor)).send({ version: 1, title: 'A' }).expect(200);
      const stale = await api()
        .patch(`/api/cards/${created.id}`)
        .set(as(owner))
        .send({ version: 1, title: 'B' })
        .expect(409);
      expect(stale.body.code).toBe('CARD_CONFLICT');
      expect(stale.body.details.current).toMatchObject({ title: 'A', version: 2 });
    });

    it('lets exactly one of several parallel edits win', async () => {
      const { boardId, columnId } = await setup();
      const created = (await createCard(boardId, columnId).expect(201)).body;
      const results = await Promise.all(
        Array.from({ length: 10 }, (_, index) =>
          api()
            .patch(`/api/cards/${created.id}`)
            .set(as(editor))
            .send({ version: 1, title: `T${index}` }),
        ),
      );
      expect(results.filter((response) => response.status === 200)).toHaveLength(1);
      expect(results.filter((response) => response.status === 409)).toHaveLength(9);
      const card = await ctx.prisma.card.findUniqueOrThrow({ where: { id: created.id } });
      expect(card.version).toBe(2);
    });

    it('saves nothing when the history entry cannot be written', async () => {
      const { boardId, columnId } = await setup();
      const created = (await createCard(boardId, columnId).expect(201)).body;
      const fn = `fail_history_${created.id.replace(/-/g, '')}`;
      await ctx.prisma.$executeRawUnsafe(
        `CREATE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'history unavailable'; END $$`,
      );
      await ctx.prisma.$executeRawUnsafe(
        `CREATE TRIGGER ${fn} BEFORE INSERT ON card_activity FOR EACH ROW WHEN (NEW.card_id = '${created.id}'::uuid) EXECUTE FUNCTION ${fn}()`,
      );
      try {
        const response = await api()
          .patch(`/api/cards/${created.id}`)
          .set(as(editor))
          .send({ version: 1, title: 'Renamed' });
        expect(response.status).toBeGreaterThanOrEqual(500);
      } finally {
        await ctx.prisma.$executeRawUnsafe(`DROP TRIGGER ${fn} ON card_activity`);
        await ctx.prisma.$executeRawUnsafe(`DROP FUNCTION ${fn}()`);
      }
      const card = await ctx.prisma.card.findUniqueOrThrow({ where: { id: created.id } });
      expect(card).toMatchObject({ title: 'Card', version: 1 });
      const activity = await api().get(`/api/cards/${created.id}/activity`).set(as(editor)).expect(200);
      expect(activity.body.items).toHaveLength(1);
    });

    it('requires a version', async () => {
      const { boardId, columnId } = await setup();
      const created = (await createCard(boardId, columnId).expect(201)).body;
      await api().patch(`/api/cards/${created.id}`).set(as(editor)).send({ title: 'x' }).expect(400);
    });

    it('does not change the version for a no-op edit and does not write history', async () => {
      const { boardId, columnId } = await setup();
      const created = (await createCard(boardId, columnId).expect(201)).body;
      const same = await api()
        .patch(`/api/cards/${created.id}`)
        .set(as(editor))
        .send({ version: 1, title: 'Card' })
        .expect(200);
      expect(same.body.version).toBe(1);
      const activity = await api().get(`/api/cards/${created.id}/activity`).set(as(editor)).expect(200);
      expect(activity.body.items).toHaveLength(1);
    });

    it('replaces labels, clears the assignee and merges custom values', async () => {
      const { boardId, columnId, labelId } = await setup();
      await ctx.prisma.customField.create({ data: { boardId, key: 'points', name: 'Points', type: 'NUMBER' } });
      await ctx.prisma.customField.create({ data: { boardId, key: 'note', name: 'Note', type: 'TEXT' } });
      const created = (
        await createCard(boardId, columnId, { assigneeId: viewer.id, custom: { points: 3, note: 'a' } }).expect(201)
      ).body;
      const updated = await api()
        .patch(`/api/cards/${created.id}`)
        .set(as(editor))
        .send({ version: 1, labelIds: [labelId], assigneeId: null, custom: { points: null, note: 'b' } })
        .expect(200);
      expect(updated.body.labelIds).toEqual([labelId]);
      expect(updated.body.assigneeId).toBeNull();
      expect(updated.body.custom).toEqual({ note: 'b' });
    });

    it('forbids viewers from editing', async () => {
      const { boardId, columnId } = await setup();
      const created = (await createCard(boardId, columnId).expect(201)).body;
      await api().patch(`/api/cards/${created.id}`).set(as(viewer)).send({ version: 1, title: 'x' }).expect(403);
    });
  });

  describe('read and delete', () => {
    it('returns the card to any member and 403 to outsiders', async () => {
      const { boardId, columnId } = await setup();
      const created = (await createCard(boardId, columnId).expect(201)).body;
      await api().get(`/api/cards/${created.id}`).set(as(viewer)).expect(200);
      await api().get(`/api/cards/${created.id}`).set(as(outsider)).expect(403);
    });

    it('deletes a card, frees the slot and removes its history', async () => {
      const { boardId, columnId } = await setup(1);
      const created = (await createCard(boardId, columnId).expect(201)).body;
      await api().delete(`/api/cards/${created.id}`).set(as(viewer)).expect(403);
      await api().delete(`/api/cards/${created.id}`).set(as(editor)).expect(204);
      await api().get(`/api/cards/${created.id}`).set(as(editor)).expect(404);
      await createCard(boardId, columnId).expect(201);
      expect(await ctx.prisma.cardActivity.count({ where: { cardId: created.id } })).toBe(0);
    });
  });

  describe('custom field definitions', () => {
    it('lets only the owner manage them and validates the definition', async () => {
      const { boardId } = await setup();
      const body = { key: 'team', name: 'Team', type: 'SELECT', options: ['A', 'B'] };
      await api().post(`/api/boards/${boardId}/custom-fields`).set(as(editor)).send(body).expect(403);
      await api().post(`/api/boards/${boardId}/custom-fields`).set(as(owner)).send(body).expect(201);
      await api().post(`/api/boards/${boardId}/custom-fields`).set(as(owner)).send(body).expect(409);
      await api()
        .post(`/api/boards/${boardId}/custom-fields`)
        .set(as(owner))
        .send({ ...body, key: 'x', options: [] })
        .expect(400);
      await api()
        .post(`/api/boards/${boardId}/custom-fields`)
        .set(as(owner))
        .send({ key: 'Bad Key', name: 'x', type: 'TEXT' })
        .expect(400);
    });

    it('removes a deleted field from every card of the board', async () => {
      const { boardId, columnId } = await setup();
      const field = (
        await api()
          .post(`/api/boards/${boardId}/custom-fields`)
          .set(as(owner))
          .send({ key: 'points', name: 'Points', type: 'NUMBER' })
          .expect(201)
      ).body;
      const card = (await createCard(boardId, columnId, { custom: { points: 5 } }).expect(201)).body;
      await api().delete(`/api/custom-fields/${field.id}`).set(as(owner)).expect(204);
      const after = await api().get(`/api/cards/${card.id}`).set(as(editor)).expect(200);
      expect(after.body.custom).toEqual({});
    });
  });
});
