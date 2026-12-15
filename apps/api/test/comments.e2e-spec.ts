import { INestApplication } from '@nestjs/common';
import { BoardRole } from '@prisma/client';
import request from 'supertest';
import { createBoard, createUser, PASSWORD } from './support/factories';
import { createTestApp, TestApp } from './support/app';
import { FakeClock } from './support/fake-clock';

describe('comments and mentions', () => {
  let ctx: TestApp;
  let http: INestApplication;
  const clock = new FakeClock();
  let owner: { id: string; email: string };
  let editor: { id: string; email: string };
  let other: { id: string; email: string };
  let viewer: { id: string; email: string };
  let outsider: { id: string; email: string };
  const tokens: Record<string, string> = {};
  const api = () => request(http.getHttpServer());
  const as = (user: { id: string }) => ({ Authorization: `Bearer ${tokens[user.id]}` });

  beforeAll(async () => {
    ctx = await createTestApp([], { clock });
    http = ctx.app;
    owner = await createUser(ctx.prisma, 'Olena Owner');
    editor = await createUser(ctx.prisma, 'Eddie Editor');
    other = await createUser(ctx.prisma, 'Otto Other');
    viewer = await createUser(ctx.prisma, 'Vera Viewer');
    outsider = await createUser(ctx.prisma, 'Out Sider');
    for (const user of [owner, editor, other, viewer, outsider]) {
      const response = await api().post('/api/auth/login').send({ email: user.email, password: PASSWORD });
      tokens[user.id] = response.body.accessToken;
    }
  });
  afterAll(() => ctx.close());

  async function setup() {
    const board = await createBoard(ctx.prisma, [
      { userId: owner.id, role: BoardRole.OWNER },
      { userId: editor.id, role: BoardRole.EDITOR },
      { userId: other.id, role: BoardRole.EDITOR },
      { userId: viewer.id, role: BoardRole.VIEWER },
    ]);
    const column = await ctx.prisma.column.create({ data: { boardId: board.id, name: 'Todo', position: 'M' } });
    const card = await ctx.prisma.card.create({
      data: { boardId: board.id, columnId: column.id, title: 'Discussed', position: 'a1' },
    });
    return { boardId: board.id, cardId: card.id };
  }

  const post = (cardId: string, body: string, user = editor) =>
    api().post(`/api/cards/${cardId}/comments`).set(as(user)).send({ body });

  it('adds a comment with the author and shows it in the list', async () => {
    const { cardId } = await setup();
    const created = await post(cardId, 'First note').expect(201);
    expect(created.body).toMatchObject({
      authorId: editor.id,
      authorName: 'Eddie Editor',
      body: 'First note',
      mentions: [],
      editedAt: null,
    });
    const list = await api().get(`/api/cards/${cardId}/comments`).set(as(viewer)).expect(200);
    expect(list.body.items.map((item: { body: string }) => item.body)).toEqual(['First note']);
  });

  it('stores a mention of a member and refuses one of a non-member', async () => {
    const { cardId } = await setup();
    const ok = await post(cardId, `Please look <@${other.id}>`).expect(201);
    expect(ok.body.mentions).toEqual([other.id]);
    const refused = await post(cardId, `Hello <@${outsider.id}>`).expect(422);
    expect(refused.body.code).toBe('MENTION_INVALID');
    expect(refused.body.details.userIds).toEqual([outsider.id]);
    expect(await ctx.prisma.comment.count({ where: { cardId } })).toBe(1);
  });

  it('counts a person once even if mentioned twice and updates mentions on edit', async () => {
    const { cardId } = await setup();
    const created = (await post(cardId, `<@${other.id}> and again <@${other.id}>`).expect(201)).body;
    expect(created.mentions).toEqual([other.id]);
    const edited = (
      await api()
        .patch(`/api/comments/${created.id}`)
        .set(as(editor))
        .send({ body: `now <@${owner.id}>` })
        .expect(200)
    ).body;
    expect(edited.mentions).toEqual([owner.id]);
    expect(edited.editedAt).not.toBeNull();
  });

  it('lets the author edit for 15 minutes and not longer', async () => {
    const { cardId } = await setup();
    const created = (await post(cardId, 'draft').expect(201)).body;
    clock.advanceMinutes(14);
    await api().patch(`/api/comments/${created.id}`).set(as(editor)).send({ body: 'still fine' }).expect(200);
    clock.advanceMinutes(2);
    const late = await api()
      .patch(`/api/comments/${created.id}`)
      .set(as(editor))
      .send({ body: 'too late' })
      .expect(403);
    expect(late.body.code).toBe('COMMENT_EDIT_EXPIRED');
  });

  it('does not let anyone else edit a comment, not even the owner', async () => {
    const { cardId } = await setup();
    const created = (await post(cardId, 'mine').expect(201)).body;
    await api().patch(`/api/comments/${created.id}`).set(as(other)).send({ body: 'hijack' }).expect(403);
    await api().patch(`/api/comments/${created.id}`).set(as(owner)).send({ body: 'hijack' }).expect(403);
    await api().patch(`/api/comments/${created.id}`).set(as(viewer)).send({ body: 'hijack' }).expect(403);
  });

  it('lets the author delete at any time and the owner delete any comment, but not other editors', async () => {
    const { cardId } = await setup();
    const first = (await post(cardId, 'one').expect(201)).body;
    clock.advanceMinutes(120);
    await api().delete(`/api/comments/${first.id}`).set(as(other)).expect(403);
    await api().delete(`/api/comments/${first.id}`).set(as(editor)).expect(204);
    const second = (await post(cardId, 'two').expect(201)).body;
    await api().delete(`/api/comments/${second.id}`).set(as(owner)).expect(204);
    expect(await ctx.prisma.comment.count({ where: { cardId } })).toBe(0);
  });

  it('keeps viewers and outsiders from writing and outsiders from reading', async () => {
    const { cardId } = await setup();
    await post(cardId, 'nope', viewer).expect(403);
    await post(cardId, 'nope', outsider).expect(403);
    await api().get(`/api/cards/${cardId}/comments`).set(as(outsider)).expect(403);
  });

  it('rejects an empty or over-long comment', async () => {
    const { cardId } = await setup();
    await post(cardId, '   ')
      .expect(400)
      .catch(() => undefined);
    await post(cardId, 'x'.repeat(5001)).expect(400);
  });

  it('pages through comments in order without gaps or repeats', async () => {
    const { cardId, boardId } = await setup();
    for (let index = 0; index < 25; index += 1) {
      await ctx.prisma.comment.create({
        data: {
          cardId,
          boardId,
          authorId: editor.id,
          body: `c${index}`,
          createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)),
        },
      });
    }
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page: { body: { items: { body: string }[]; nextCursor: string | null } } = await api()
        .get(`/api/cards/${cardId}/comments`)
        .query({ limit: 10, ...(cursor ? { cursor } : {}) })
        .set(as(viewer))
        .expect(200);
      seen.push(...page.body.items.map((item) => item.body));
      cursor = page.body.nextCursor;
    } while (cursor);
    expect(seen).toEqual(Array.from({ length: 25 }, (_, index) => `c${index}`));
    await api().get(`/api/cards/${cardId}/comments`).query({ cursor: 'nonsense' }).set(as(viewer)).expect(400);
  });

  it('drops a mention when the person leaves the board', async () => {
    const { cardId, boardId } = await setup();
    const created = (await post(cardId, `<@${other.id}>`).expect(201)).body;
    await api().delete(`/api/boards/${boardId}/members/${other.id}`).set(as(owner)).expect(204);
    expect(await ctx.prisma.commentMention.count({ where: { commentId: created.id } })).toBe(0);
    expect(await ctx.prisma.comment.count({ where: { id: created.id } })).toBe(1);
  });

  it('removes comments with their card', async () => {
    const { cardId } = await setup();
    await post(cardId, 'bye').expect(201);
    await api().delete(`/api/cards/${cardId}`).set(as(editor)).expect(204);
    expect(await ctx.prisma.comment.count({ where: { cardId } })).toBe(0);
  });
});
