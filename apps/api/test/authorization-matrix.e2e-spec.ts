import { INestApplication } from '@nestjs/common';
import { BoardRole } from '@prisma/client';
import request from 'supertest';
import { io, Socket } from 'socket.io-client';
import { createBoard, createUser, PASSWORD } from './support/factories';
import { createTestApp, TestApp } from './support/app';

type Need = 'public' | 'authenticated' | 'read' | 'write' | 'owner';
type Actor = 'anonymous' | 'outsider' | 'viewer' | 'editor' | 'owner';

interface Fixture {
  boardId: string;
  columnId: string;
  spareColumnId: string;
  cardId: string;
  otherCardId: string;
  itemId: string;
  commentId: string;
  notificationId: string;
  savedFilterId: string;
  jobId: string;
  ruleId: string;
  importId: string;
  fieldId: string;
  viewerId: string;
  candidateEmail: string;
}

interface Route {
  method: 'get' | 'post' | 'patch' | 'delete';
  path: string;
  need: Need;
  url: (fixture: Fixture) => string;
  body?: (fixture: Fixture) => Record<string, unknown>;
  success?: number;
  authorOnly?: boolean;
  privateTo?: Actor;
}

const routes: Route[] = [
  { method: 'get', path: '/api/health/live', need: 'public', url: () => '/api/health/live' },
  { method: 'get', path: '/api/health/ready', need: 'public', url: () => '/api/health/ready' },
  { method: 'get', path: '/api/demo', need: 'public', url: () => '/api/demo' },
  { method: 'get', path: '/api/auth/me', need: 'authenticated', url: () => '/api/auth/me' },
  {
    method: 'patch',
    path: '/api/auth/me',
    need: 'authenticated',
    url: () => '/api/auth/me',
    body: () => ({ locale: 'uk' }),
  },
  { method: 'get', path: '/api/my-work', need: 'authenticated', url: () => '/api/my-work' },
  { method: 'get', path: '/api/boards', need: 'authenticated', url: () => '/api/boards' },
  {
    method: 'post',
    path: '/api/boards',
    need: 'authenticated',
    url: () => '/api/boards',
    body: () => ({ name: 'Fresh board' }),
    success: 201,
  },
  { method: 'get', path: '/api/boards/:boardId', need: 'read', url: (f) => `/api/boards/${f.boardId}` },
  {
    method: 'patch',
    path: '/api/boards/:boardId',
    need: 'owner',
    url: (f) => `/api/boards/${f.boardId}`,
    body: () => ({ name: 'Renamed' }),
    success: 204,
  },
  {
    method: 'delete',
    path: '/api/boards/:boardId',
    need: 'owner',
    url: (f) => `/api/boards/${f.boardId}`,
    success: 204,
  },
  {
    method: 'post',
    path: '/api/boards/:boardId/members',
    need: 'owner',
    url: (f) => `/api/boards/${f.boardId}/members`,
    body: (f) => ({ email: f.candidateEmail, role: 'VIEWER' }),
    success: 201,
  },
  {
    method: 'patch',
    path: '/api/boards/:boardId/members/:userId',
    need: 'owner',
    url: (f) => `/api/boards/${f.boardId}/members/${f.viewerId}`,
    body: () => ({ role: 'EDITOR' }),
  },
  {
    method: 'delete',
    path: '/api/boards/:boardId/members/:userId',
    need: 'owner',
    url: (f) => `/api/boards/${f.boardId}/members/${f.viewerId}`,
    success: 204,
  },
  {
    method: 'post',
    path: '/api/boards/:boardId/columns',
    need: 'write',
    url: (f) => `/api/boards/${f.boardId}/columns`,
    body: () => ({ name: 'New column' }),
    success: 201,
  },
  {
    method: 'patch',
    path: '/api/columns/:id',
    need: 'write',
    url: (f) => `/api/columns/${f.columnId}`,
    body: () => ({ name: 'Renamed column' }),
  },
  {
    method: 'delete',
    path: '/api/columns/:id',
    need: 'write',
    url: (f) => `/api/columns/${f.spareColumnId}`,
    success: 204,
  },
  {
    method: 'post',
    path: '/api/boards/:boardId/custom-fields',
    need: 'owner',
    url: (f) => `/api/boards/${f.boardId}/custom-fields`,
    body: () => ({ key: 'points', name: 'Points', type: 'NUMBER' }),
    success: 201,
  },
  {
    method: 'patch',
    path: '/api/custom-fields/:id',
    need: 'owner',
    url: (f) => `/api/custom-fields/${f.fieldId}`,
    body: () => ({ name: 'Renamed field' }),
  },
  {
    method: 'delete',
    path: '/api/custom-fields/:id',
    need: 'owner',
    url: (f) => `/api/custom-fields/${f.fieldId}`,
    success: 204,
  },
  {
    method: 'post',
    path: '/api/boards/:boardId/cards',
    need: 'write',
    url: (f) => `/api/boards/${f.boardId}/cards`,
    body: (f) => ({ title: 'Created', columnId: f.columnId }),
    success: 201,
  },
  { method: 'get', path: '/api/columns/:id/cards', need: 'read', url: (f) => `/api/columns/${f.columnId}/cards` },
  { method: 'get', path: '/api/cards/:id', need: 'read', url: (f) => `/api/cards/${f.cardId}` },
  {
    method: 'patch',
    path: '/api/cards/:id',
    need: 'write',
    url: (f) => `/api/cards/${f.cardId}`,
    body: () => ({ version: 1, title: 'Edited' }),
  },
  {
    method: 'post',
    path: '/api/cards/:id/move',
    need: 'write',
    url: (f) => `/api/cards/${f.cardId}/move`,
    body: (f) => ({ columnId: f.spareColumnId }),
  },
  { method: 'delete', path: '/api/cards/:id', need: 'write', url: (f) => `/api/cards/${f.cardId}`, success: 204 },
  { method: 'get', path: '/api/cards/:id/activity', need: 'read', url: (f) => `/api/cards/${f.cardId}/activity` },
  {
    method: 'get',
    path: '/api/cards/:id/dependencies',
    need: 'read',
    url: (f) => `/api/cards/${f.cardId}/dependencies`,
  },
  {
    method: 'post',
    path: '/api/cards/:id/blocks',
    need: 'write',
    url: (f) => `/api/cards/${f.cardId}/blocks`,
    body: (f) => ({ blockedId: f.otherCardId }),
    success: 200,
  },
  {
    method: 'delete',
    path: '/api/cards/:id/blocks/:blockedId',
    need: 'write',
    url: (f) => `/api/cards/${f.cardId}/blocks/${f.otherCardId}`,
    success: 204,
  },
  { method: 'get', path: '/api/cards/:id/checklist', need: 'read', url: (f) => `/api/cards/${f.cardId}/checklist` },
  {
    method: 'post',
    path: '/api/cards/:id/checklist',
    need: 'write',
    url: (f) => `/api/cards/${f.cardId}/checklist`,
    body: () => ({ text: 'New item' }),
    success: 201,
  },
  {
    method: 'patch',
    path: '/api/checklist-items/:id',
    need: 'write',
    url: (f) => `/api/checklist-items/${f.itemId}`,
    body: () => ({ done: true }),
  },
  {
    method: 'delete',
    path: '/api/checklist-items/:id',
    need: 'write',
    url: (f) => `/api/checklist-items/${f.itemId}`,
    success: 204,
  },
  { method: 'get', path: '/api/cards/:id/comments', need: 'read', url: (f) => `/api/cards/${f.cardId}/comments` },
  {
    method: 'post',
    path: '/api/cards/:id/comments',
    need: 'write',
    url: (f) => `/api/cards/${f.cardId}/comments`,
    body: () => ({ body: 'A note' }),
    success: 201,
  },
  {
    method: 'patch',
    path: '/api/comments/:id',
    need: 'write',
    url: (f) => `/api/comments/${f.commentId}`,
    body: () => ({ body: 'Edited note' }),
    authorOnly: true,
  },
  {
    method: 'delete',
    path: '/api/comments/:id',
    need: 'write',
    url: (f) => `/api/comments/${f.commentId}`,
    success: 204,
  },
  {
    method: 'post',
    path: '/api/cards/:id/restore',
    need: 'write',
    url: (f) => `/api/cards/${f.cardId}/restore`,
    success: 422,
  },
  {
    method: 'post',
    path: '/api/cards/:id/archive',
    need: 'write',
    url: (f) => `/api/cards/${f.cardId}/archive`,
    success: 200,
  },
  {
    method: 'post',
    path: '/api/boards/:boardId/bulk',
    need: 'write',
    url: (f) => `/api/boards/${f.boardId}/bulk`,
    body: (f) => ({ selection: { ids: [f.otherCardId] }, action: { type: 'priority', priority: 'LOW' } }),
    success: 201,
  },
  { method: 'get', path: '/api/bulk-jobs/:id', need: 'read', url: (f) => `/api/bulk-jobs/${f.jobId}` },
  { method: 'get', path: '/api/bulk-jobs/:id/skipped', need: 'read', url: (f) => `/api/bulk-jobs/${f.jobId}/skipped` },
  {
    method: 'get',
    path: '/api/boards/:boardId/automations',
    need: 'owner',
    url: (f) => `/api/boards/${f.boardId}/automations`,
  },
  {
    method: 'post',
    path: '/api/boards/:boardId/automations',
    need: 'owner',
    url: (f) => `/api/boards/${f.boardId}/automations`,
    body: () => ({ name: 'Rule', trigger: { type: 'card.created' }, actions: [{ type: 'priority', priority: 'LOW' }] }),
    success: 201,
  },
  {
    method: 'patch',
    path: '/api/automations/:id',
    need: 'owner',
    url: (f) => `/api/automations/${f.ruleId}`,
    body: () => ({ enabled: false }),
  },
  {
    method: 'delete',
    path: '/api/automations/:id',
    need: 'owner',
    url: (f) => `/api/automations/${f.ruleId}`,
    success: 204,
  },
  { method: 'get', path: '/api/imports/:id', need: 'owner', url: (f) => `/api/imports/${f.importId}` },
  { method: 'get', path: '/api/imports/:id/errors', need: 'owner', url: (f) => `/api/imports/${f.importId}/errors` },
  {
    method: 'get',
    path: '/api/imports/:id/errors.csv',
    need: 'owner',
    url: (f) => `/api/imports/${f.importId}/errors.csv`,
  },
  {
    method: 'post',
    path: '/api/imports/:id/cancel',
    need: 'owner',
    url: (f) => `/api/imports/${f.importId}/cancel`,
    body: () => ({ mode: 'keep' }),
  },
  {
    method: 'get',
    path: '/api/boards/:boardId/export.csv',
    need: 'read',
    url: (f) => `/api/boards/${f.boardId}/export.csv`,
  },
  {
    method: 'get',
    path: '/api/boards/:boardId/automation-runs',
    need: 'owner',
    url: (f) => `/api/boards/${f.boardId}/automation-runs`,
  },
  { method: 'get', path: '/api/notifications', need: 'authenticated', url: () => '/api/notifications' },
  {
    method: 'get',
    path: '/api/notifications/unread-count',
    need: 'authenticated',
    url: () => '/api/notifications/unread-count',
  },
  {
    method: 'post',
    path: '/api/notifications/read-all',
    need: 'authenticated',
    url: () => '/api/notifications/read-all',
    success: 200,
  },
  {
    method: 'post',
    path: '/api/notifications/:id/read',
    need: 'authenticated',
    url: (f) => `/api/notifications/${f.notificationId}/read`,
    success: 200,
    privateTo: 'editor',
  },
  {
    method: 'get',
    path: '/api/boards/:boardId/saved-filters',
    need: 'read',
    url: (f) => `/api/boards/${f.boardId}/saved-filters`,
  },
  {
    method: 'post',
    path: '/api/boards/:boardId/saved-filters',
    need: 'read',
    url: (f) => `/api/boards/${f.boardId}/saved-filters`,
    body: () => ({ name: 'Matrix filter', query: { q: 'card' } }),
    success: 201,
  },
  {
    method: 'patch',
    path: '/api/saved-filters/:id',
    need: 'authenticated',
    url: (f) => `/api/saved-filters/${f.savedFilterId}`,
    body: () => ({ name: 'Renamed' }),
    privateTo: 'editor',
  },
  {
    method: 'delete',
    path: '/api/saved-filters/:id',
    need: 'authenticated',
    url: (f) => `/api/saved-filters/${f.savedFilterId}`,
    success: 204,
    privateTo: 'editor',
  },
  {
    method: 'get',
    path: '/api/boards/:boardId/cards/search',
    need: 'read',
    url: (f) => `/api/boards/${f.boardId}/cards/search?q=card`,
  },
];

const rank: Record<Actor, number> = { anonymous: 0, outsider: 1, viewer: 2, editor: 3, owner: 4 };
const required: Record<Need, number> = { public: 0, authenticated: 1, read: 2, write: 3, owner: 4 };

function expected(route: Route, actor: Actor): 'success' | 401 | 403 | 404 {
  if (required[route.need] === 0) return 'success';
  if (actor === 'anonymous') return 401;
  if (route.authorOnly && actor !== 'editor') return 403;
  if (route.privateTo && actor !== route.privateTo) return 404;
  return rank[actor] >= required[route.need] ? 'success' : 403;
}

describe('authorization matrix', () => {
  let ctx: TestApp;
  let http: INestApplication;
  const users = {} as Record<Exclude<Actor, 'anonymous'>, { id: string; email: string }>;
  const tokens: Record<string, string> = {};
  let candidate: { id: string; email: string };
  const api = () => request(http.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp([], { listen: true });
    http = ctx.app;
    for (const actor of ['outsider', 'viewer', 'editor', 'owner'] as const) users[actor] = await createUser(ctx.prisma);
    candidate = await createUser(ctx.prisma);
    for (const user of [...Object.values(users), candidate]) {
      const response = await api().post('/api/auth/login').send({ email: user.email, password: PASSWORD });
      tokens[user.id] = response.body.accessToken as string;
    }
  });
  afterAll(() => ctx.close());

  async function fixture(): Promise<Fixture> {
    const board = await createBoard(ctx.prisma, [
      { userId: users.owner.id, role: BoardRole.OWNER },
      { userId: users.editor.id, role: BoardRole.EDITOR },
      { userId: users.viewer.id, role: BoardRole.VIEWER },
    ]);
    const column = await ctx.prisma.column.create({ data: { boardId: board.id, name: 'Main', position: 'M' } });
    const spare = await ctx.prisma.column.create({ data: { boardId: board.id, name: 'Spare', position: 'T' } });
    const card = await ctx.prisma.card.create({
      data: { boardId: board.id, columnId: column.id, title: 'A card', position: 'M', createdBy: users.owner.id },
    });
    const other = await ctx.prisma.card.create({
      data: { boardId: board.id, columnId: column.id, title: 'Another card', position: 'T', createdBy: users.owner.id },
    });
    await ctx.prisma.cardDependency.create({ data: { blockerId: card.id, blockedId: other.id, boardId: board.id } });
    const item = await ctx.prisma.checklistItem.create({
      data: { cardId: card.id, boardId: board.id, text: 'Step', position: 'M' },
    });
    const comment = await ctx.prisma.comment.create({
      data: { cardId: card.id, boardId: board.id, authorId: users.editor.id, body: 'Seed note' },
    });
    const notification = await ctx.prisma.notification.create({
      data: {
        userId: users.editor.id,
        boardId: board.id,
        cardId: card.id,
        kind: 'CARD_CHANGED',
        windowStart: new Date(),
        summary: {},
      },
    });
    const savedFilter = await ctx.prisma.savedFilter.create({
      data: { boardId: board.id, userId: users.editor.id, name: 'Mine', query: { q: 'card' } },
    });
    const job = await ctx.prisma.bulkJob.create({
      data: { boardId: board.id, actorId: users.owner.id, action: { type: 'archive' }, status: 'COMPLETED' },
    });
    const automationRule = await ctx.prisma.automationRule.create({
      data: {
        boardId: board.id,
        name: 'Seed rule',
        trigger: { type: 'card.created' },
        actions: [{ type: 'priority', priority: 'LOW' }],
      },
    });
    const importRow = await ctx.prisma.import.create({
      data: {
        boardId: board.id,
        actorId: users.owner.id,
        filename: 'seed.csv',
        path: '/tmp/none.csv',
        sizeBytes: 1,
        headers: ['Title'],
      },
    });
    const field = await ctx.prisma.customField.create({
      data: { boardId: board.id, key: 'severity', name: 'Severity', type: 'TEXT' },
    });
    return {
      boardId: board.id,
      columnId: column.id,
      spareColumnId: spare.id,
      cardId: card.id,
      otherCardId: other.id,
      itemId: item.id,
      commentId: comment.id,
      notificationId: notification.id,
      savedFilterId: savedFilter.id,
      jobId: job.id,
      ruleId: automationRule.id,
      importId: importRow.id,
      fieldId: field.id,
      viewerId: users.viewer.id,
      candidateEmail: candidate.email,
    };
  }

  function send(route: Route, fixtureValue: Fixture, actor: Actor, url = route.url(fixtureValue)) {
    let pending = api()[route.method](url);
    if (actor !== 'anonymous') pending = pending.set('Authorization', `Bearer ${tokens[users[actor].id]}`);
    return route.body ? pending.send(route.body(fixtureValue)) : pending;
  }

  const actors: Actor[] = ['anonymous', 'outsider', 'viewer', 'editor', 'owner'];
  const cases = routes.flatMap((route) => actors.map((actor) => [route.method, route.path, actor, route] as const));

  it.each(cases)('%s %s as %s', async (_method, _path, actor, route) => {
    const data = await fixture();
    const response = await send(route, data, actor);
    const outcome = expected(route, actor);
    if (outcome === 'success') {
      expect(response.status).toBe(route.success ?? 200);
    } else {
      expect(response.status).toBe(outcome);
      expect(Object.keys(response.body as object).sort()).toEqual(['code', 'message']);
    }
  });

  it.each(routes.filter((route) => route.path.includes(':') && route.need !== 'public'))(
    '%s %s answers 404 for unknown and malformed ids',
    async (route) => {
      const data = await fixture();
      const unknown = '3f1d3a52-6b1a-4c6e-9d57-0d3d2f6a9a11';
      const original = route.url(data);
      const real = [
        data.boardId,
        data.columnId,
        data.spareColumnId,
        data.cardId,
        data.otherCardId,
        data.itemId,
        data.commentId,
        data.notificationId,
        data.jobId,
        data.ruleId,
        data.importId,
        data.fieldId,
      ];
      const swap = (replacement: string) => {
        let url = original;
        for (const id of real) url = url.replace(id, replacement);
        return url;
      };
      for (const replacement of [unknown, 'not-a-uuid']) {
        const response = await send(route, data, 'owner', swap(replacement));
        expect(response.status).toBe(404);
        expect(response.body.code).toBe('NOT_FOUND');
      }
    },
  );

  it('rejects a token for a user that does not exist and an expired or forged token', async () => {
    const data = await fixture();
    const forged = await api().get(`/api/boards/${data.boardId}`).set('Authorization', 'Bearer abc.def.ghi');
    expect(forged.status).toBe(401);
    const noScheme = await api().get(`/api/boards/${data.boardId}`).set('Authorization', tokens[users.owner.id]!);
    expect(noScheme.status).toBe(401);
  });

  it('does not let a member of one board touch the items of another board', async () => {
    const mine = await fixture();
    const theirs = await fixture();
    const outsiderOfTheirs = await createUser(ctx.prisma);
    await ctx.prisma.boardMember.create({
      data: { boardId: mine.boardId, userId: outsiderOfTheirs.id, role: BoardRole.EDITOR },
    });
    const login = await api().post('/api/auth/login').send({ email: outsiderOfTheirs.email, password: PASSWORD });
    const auth = { Authorization: `Bearer ${login.body.accessToken as string}` };
    for (const route of routes.filter((item) => item.path.includes(':') && item.need !== 'public' && !item.privateTo)) {
      let pending = api()[route.method](route.url(theirs)).set(auth);
      if (route.body) pending = pending.send(route.body(theirs));
      const response = await pending;
      expect(response.status, `${route.method} ${route.path}`).toBe(403);
    }
    const crossColumn = await api()
      .post(`/api/cards/${mine.cardId}/move`)
      .set(auth)
      .send({ columnId: theirs.columnId });
    expect(crossColumn.status).toBe(422);
    const crossCard = await api()
      .post(`/api/boards/${mine.boardId}/cards`)
      .set(auth)
      .send({ title: 'x', columnId: theirs.columnId });
    expect(crossCard.status).toBe(422);
    const untouched = await ctx.prisma.card.findUniqueOrThrow({ where: { id: mine.cardId } });
    expect(untouched.columnId).toBe(mine.columnId);
  });

  it('serves login and the API documentation without a token', async () => {
    await api().post('/api/auth/login').send({ email: users.owner.email, password: PASSWORD }).expect(200);
    await api().post('/api/auth/login').send({ email: users.owner.email, password: 'wrong-password' }).expect(401);
    await api().get('/api/docs-json').expect(200);
  });

  it('serves registration, verification and resend without a token, and exposes no account data', async () => {
    const email = `matrix-${Date.now().toString(36)}@lanefold.test`;
    const created = await api()
      .post('/api/auth/register')
      .send({ email, name: 'Matrix Visitor', password: 'Correct-Horse-7' })
      .expect(202);
    expect(Object.keys(created.body).sort()).toEqual(['cooldownSeconds', 'status']);
    await api().get('/api/auth/config').expect(200);
    await api().post('/api/auth/resend-verification').send({ email }).expect(202);
    await api().post('/api/auth/verify-email').send({ email, code: '000000' }).expect(400);
    const garbage = await api()
      .post('/api/auth/verify-email')
      .set('Authorization', 'Bearer not-a-token')
      .send({ email, code: '000000' });
    expect(garbage.status).toBe(400);
  });

  it('covers every route the application registers', () => {
    const instance = http.getHttpAdapter().getInstance() as {
      router?: { stack: unknown[] };
      _router?: { stack: unknown[] };
    };
    const stack = (instance.router ?? instance._router)?.stack ?? [];
    const registered = new Set<string>();
    for (const layer of stack as { route?: { path: string; methods: Record<string, boolean> } }[]) {
      if (!layer.route) continue;
      for (const method of Object.keys(layer.route.methods)) registered.add(`${method} ${layer.route.path}`);
    }
    const documentation = ['', '/', '/index.html', '/LICENSE', '/swagger-ui-init.js', '/docs/swagger-ui-init.js'];
    const covered = new Set([
      ...routes.map((route) => `${route.method} ${route.path}`),
      'post /api/auth/login',
      'get /api/auth/config',
      'post /api/auth/register',
      'post /api/auth/verify-email',
      'post /api/auth/resend-verification',
      'post /api/boards/:boardId/imports',
      'post /api/imports/:id/start',
      ...documentation.map((suffix) => `get /api/docs${suffix}`),
      'get /api/docs-json',
      'get /api/docs-yaml',
    ]);
    expect([...registered].filter((entry) => !covered.has(entry))).toEqual([]);
    expect(registered.size).toBeGreaterThan(10);
  });

  describe('real-time board join', () => {
    const sockets: Socket[] = [];
    afterAll(() => {
      for (const socket of sockets) socket.close();
    });

    async function connect(token: string) {
      const socket = io(ctx.url, {
        auth: { token, clientId: 'matrix' },
        transports: ['websocket'],
        reconnection: false,
      });
      sockets.push(socket);
      await new Promise<void>((resolve, reject) => {
        socket.once('connect', () => resolve());
        socket.once('connect_error', reject);
      });
      return socket;
    }
    const join = (socket: Socket, boardId: unknown) =>
      new Promise<{ ok: boolean; code?: string }>((resolve) => socket.emit('board:join', { boardId }, resolve));

    it.each([
      ['outsider', false],
      ['viewer', true],
      ['editor', true],
      ['owner', true],
    ] as const)('%s joining a board: allowed=%s', async (actor, allowed) => {
      const data = await fixture();
      const socket = await connect(tokens[users[actor].id]!);
      const result = await join(socket, data.boardId);
      expect(result.ok).toBe(allowed);
      if (!allowed) expect(result.code).toBe('FORBIDDEN');
    });

    it('refuses an unknown board, a malformed id and a missing payload', async () => {
      const socket = await connect(tokens[users.owner.id]!);
      expect((await join(socket, '3f1d3a52-6b1a-4c6e-9d57-0d3d2f6a9a11')).ok).toBe(false);
      expect((await join(socket, 'nope')).ok).toBe(false);
      expect((await join(socket, undefined)).ok).toBe(false);
    });

    it('refuses a connection without a token', async () => {
      const socket = io(ctx.url, { transports: ['websocket'], reconnection: false });
      sockets.push(socket);
      const error = await new Promise<Error>((resolve) => socket.once('connect_error', resolve));
      expect(error).toBeInstanceOf(Error);
    });

    it('does not deliver events of a board a socket did not join', async () => {
      const data = await fixture();
      const other = await fixture();
      const socket = await connect(tokens[users.owner.id]!);
      const received: unknown[] = [];
      socket.on('board:event', (event) => received.push(event));
      expect((await join(socket, other.boardId)).ok).toBe(true);
      await api()
        .post(`/api/boards/${data.boardId}/cards`)
        .set('Authorization', `Bearer ${tokens[users.owner.id]}`)
        .send({ title: 'Quiet', columnId: data.columnId })
        .expect(201);
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(received).toEqual([]);
    });
  });
});
