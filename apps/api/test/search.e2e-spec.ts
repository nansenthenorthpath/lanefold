import { INestApplication } from '@nestjs/common';
import { BoardRole, CardPriority, Prisma } from '@prisma/client';
import request from 'supertest';
import { createBoard, createUser, PASSWORD } from './support/factories';
import { createTestApp, TestApp } from './support/app';

interface Item {
  card: { id: string; title: string };
  highlight: { title: [number, number][]; snippet: string };
}
interface Facet {
  value: string;
  count: number;
}
interface Result {
  items: Item[];
  total: number;
  facets: { assignee: Facet[]; priority: Facet[]; label: Facet[]; custom: Record<string, Facet[]> };
  nextCursor: string | null;
  asOf: string;
}

describe('card search', () => {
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
    owner = await createUser(ctx.prisma, 'Owner');
    viewer = await createUser(ctx.prisma, 'Viewer');
    outsider = await createUser(ctx.prisma, 'Outsider');
    for (const user of [owner, viewer, outsider]) {
      const response = await api().post('/api/auth/login').send({ email: user.email, password: PASSWORD });
      tokens[user.id] = response.body.accessToken;
    }
  });
  afterAll(() => ctx.close());

  let counter = 0;
  async function setup() {
    const board = await createBoard(ctx.prisma, [
      { userId: owner.id, role: BoardRole.OWNER },
      { userId: viewer.id, role: BoardRole.VIEWER },
    ]);
    const column = await ctx.prisma.column.create({ data: { boardId: board.id, name: 'Todo', position: 'M' } });
    const bug = await ctx.prisma.label.create({ data: { boardId: board.id, name: 'bug', color: '#dc2626' } });
    const feature = await ctx.prisma.label.create({ data: { boardId: board.id, name: 'feature', color: '#2563eb' } });
    await ctx.prisma.customField.create({
      data: { boardId: board.id, key: 'team', name: 'Team', type: 'SELECT', options: ['Platform', 'Growth'] },
    });
    await ctx.prisma.customField.create({ data: { boardId: board.id, key: 'points', name: 'Points', type: 'NUMBER' } });
    return { boardId: board.id, columnId: column.id, bug: bug.id, feature: feature.id };
  }

  async function addCard(
    env: { boardId: string; columnId: string },
    data: {
      title: string;
      description?: string;
      priority?: CardPriority;
      assigneeId?: string | null;
      labels?: string[];
      custom?: Prisma.InputJsonObject;
      deadline?: string;
      updatedAt?: Date;
      archived?: boolean;
    },
  ) {
    counter += 1;
    const card = await ctx.prisma.card.create({
      data: {
        boardId: env.boardId,
        columnId: env.columnId,
        title: data.title,
        description: data.description ?? '',
        position: `p${String(counter).padStart(8, '0')}`,
        priority: data.priority ?? 'MEDIUM',
        assigneeId: data.assigneeId ?? null,
        custom: data.custom ?? {},
        deadline: data.deadline ? new Date(data.deadline) : null,
        updatedAt: data.updatedAt,
        archivedAt: data.archived ? new Date() : null,
      },
    });
    for (const labelId of data.labels ?? []) {
      await ctx.prisma.cardLabel.create({ data: { cardId: card.id, labelId, boardId: env.boardId } });
    }
    return card;
  }

  const search = (boardId: string, query: Record<string, string | number> = {}, user = viewer) =>
    api().get(`/api/boards/${boardId}/cards/search`).set(as(user)).query(query);
  const titles = (result: Result) => result.items.map((item) => item.card.title);

  describe('words', () => {
    it('finds other forms of a Ukrainian word and derived words', async () => {
      const env = await setup();
      await addCard(env, { title: 'Платіжний шлюз для карток' });
      await addCard(env, { title: 'Налаштувати кеш' });
      const derived = (await search(env.boardId, { q: 'платіжка' }).expect(200)).body as Result;
      expect(titles(derived)).toEqual(['Платіжний шлюз для карток']);
      const form = (await search(env.boardId, { q: 'картка' }).expect(200)).body as Result;
      expect(titles(form)).toEqual(['Платіжний шлюз для карток']);
    });

    it('finds a misspelled word: ауторизація finds авторизація', async () => {
      const env = await setup();
      await addCard(env, { title: 'Авторизація через Google' });
      await addCard(env, { title: 'Експорт звітів' });
      const result = (await search(env.boardId, { q: 'ауторизація' }).expect(200)).body as Result;
      expect(titles(result)).toEqual(['Авторизація через Google']);
    });

    it('finds English word forms and typos', async () => {
      const env = await setup();
      await addCard(env, { title: 'Fix payment retries' });
      await addCard(env, { title: 'Update the landing page' });
      expect(titles((await search(env.boardId, { q: 'payments' }).expect(200)).body as Result)).toEqual([
        'Fix payment retries',
      ]);
      expect(titles((await search(env.boardId, { q: 'paymment' }).expect(200)).body as Result)).toEqual([
        'Fix payment retries',
      ]);
    });

    it('requires every word of the query', async () => {
      const env = await setup();
      await addCard(env, { title: 'Payment page', description: 'checkout flow' });
      await addCard(env, { title: 'Payment retries' });
      const result = (await search(env.boardId, { q: 'payment checkout' }).expect(200)).body as Result;
      expect(titles(result)).toEqual(['Payment page']);
    });

    it('ranks a title match above a description match', async () => {
      const env = await setup();
      await addCard(env, { title: 'Refactor billing', description: 'the invoice export is slow' });
      await addCard(env, { title: 'Invoice export', description: 'slow on large boards' });
      const result = (await search(env.boardId, { q: 'invoice' }).expect(200)).body as Result;
      expect(titles(result)).toEqual(['Invoice export', 'Refactor billing']);
    });

    it('returns highlight offsets for the title and a snippet', async () => {
      const env = await setup();
      await addCard(env, {
        title: 'Fix payment retries',
        description: 'The payment provider times out on the second call',
      });
      const result = (await search(env.boardId, { q: 'payment' }).expect(200)).body as Result;
      const [range] = result.items[0]?.highlight.title ?? [];
      expect('Fix payment retries'.slice(range?.[0], range?.[1])).toBe('payment');
      expect(result.items[0]?.highlight.snippet).toContain('payment');
    });

    it('sorts by the last change when there is no query', async () => {
      const env = await setup();
      await addCard(env, { title: 'old', updatedAt: new Date('2026-01-01T00:00:00Z') });
      await addCard(env, { title: 'new', updatedAt: new Date('2026-06-01T00:00:00Z') });
      await addCard(env, { title: 'middle', updatedAt: new Date('2026-03-01T00:00:00Z') });
      expect(titles((await search(env.boardId).expect(200)).body as Result)).toEqual(['new', 'middle', 'old']);
    });
  });

  describe('filters and counters', () => {
    async function seed() {
      const env = await setup();
      const other = await createUser(ctx.prisma, 'Other');
      await ctx.prisma.boardMember.create({ data: { boardId: env.boardId, userId: other.id, role: 'EDITOR' } });
      const base = { ...env };
      await addCard(base, {
        title: 'a1',
        priority: 'HIGH',
        assigneeId: owner.id,
        labels: [env.bug],
        custom: { team: 'Platform', points: 3 },
      });
      await addCard(base, {
        title: 'a2',
        priority: 'HIGH',
        assigneeId: other.id,
        labels: [env.bug, env.feature],
        custom: { team: 'Growth', points: 8 },
      });
      await addCard(base, {
        title: 'a3',
        priority: 'URGENT',
        assigneeId: owner.id,
        labels: [env.feature],
        custom: { team: 'Platform', points: 5 },
      });
      await addCard(base, {
        title: 'a4',
        priority: 'URGENT',
        assigneeId: null,
        labels: [env.bug],
        custom: { team: 'Growth' },
      });
      await addCard(base, { title: 'a5', priority: 'LOW', assigneeId: other.id, deadline: '2026-07-10T12:00:00Z' });
      await addCard(base, {
        title: 'a6',
        priority: 'MEDIUM',
        assigneeId: owner.id,
        deadline: '2026-08-20T12:00:00Z',
        labels: [env.feature],
      });
      await addCard(base, { title: 'gone', priority: 'HIGH', assigneeId: owner.id, archived: true });
      return { ...env, other: other.id };
    }
    const count = (facets: Facet[], value: string) => facets.find((facet) => facet.value === value)?.count;

    it('combines values inside a filter with OR and different filters with AND', async () => {
      const env = await seed();
      const either = (await search(env.boardId, { priority: 'HIGH,URGENT' }).expect(200)).body as Result;
      expect(titles(either).sort()).toEqual(['a1', 'a2', 'a3', 'a4']);
      const both = (
        await search(env.boardId, { priority: 'HIGH,URGENT', assignee: owner.id, label: env.bug }).expect(200)
      ).body as Result;
      expect(titles(both)).toEqual(['a1']);
      const unassigned = (await search(env.boardId, { assignee: `none,${env.other}` }).expect(200)).body as Result;
      expect(titles(unassigned).sort()).toEqual(['a2', 'a4', 'a5']);
    });

    it('counts each group with the other filters applied but not its own', async () => {
      const env = await seed();
      const result = (await search(env.boardId, { priority: 'HIGH' }).expect(200)).body as Result;
      expect(count(result.facets.priority, 'HIGH')).toBe(2);
      expect(count(result.facets.priority, 'URGENT')).toBe(2);
      expect(count(result.facets.priority, 'LOW')).toBe(1);
      expect(count(result.facets.assignee, owner.id)).toBe(1);
      expect(count(result.facets.assignee, env.other)).toBe(1);
      expect(count(result.facets.label, env.bug)).toBe(2);
      expect(count(result.facets.label, env.feature)).toBe(1);
      expect(result.total).toBe(2);
    });

    it('keeps the counters right for several filters at once', async () => {
      const env = await seed();
      const result = (
        await search(env.boardId, {
          priority: 'HIGH,URGENT',
          label: env.bug,
          assignee: owner.id,
          'cf.team': 'Platform',
        }).expect(200)
      ).body as Result;
      expect(titles(result)).toEqual(['a1']);
      expect(count(result.facets.priority, 'HIGH')).toBe(1);
      expect(count(result.facets.priority, 'URGENT')).toBe(0);
      expect(count(result.facets.priority, 'LOW')).toBe(0);
      expect(count(result.facets.assignee, owner.id)).toBe(1);
      expect(count(result.facets.assignee, env.other)).toBe(0);
      expect(count(result.facets.assignee, 'none')).toBe(0);
      expect(count(result.facets.label, env.bug)).toBe(1);
      expect(count(result.facets.label, env.feature)).toBe(1);
      expect(count(result.facets.custom.team ?? [], 'Platform')).toBe(1);
      expect(count(result.facets.custom.team ?? [], 'Growth')).toBe(0);
    });

    it('lets a group see its other values while its own filter is on', async () => {
      const env = await seed();
      const result = (await search(env.boardId, { label: env.bug, priority: 'URGENT' }).expect(200)).body as Result;
      expect(count(result.facets.label, env.bug)).toBe(1);
      expect(count(result.facets.label, env.feature)).toBe(1);
      expect(count(result.facets.priority, 'HIGH')).toBe(2);
      expect(count(result.facets.priority, 'URGENT')).toBe(1);
    });

    it('filters by deadline range and by custom fields', async () => {
      const env = await seed();
      const range = (await search(env.boardId, { deadlineFrom: '2026-07-01', deadlineTo: '2026-07-31' }).expect(200))
        .body as Result;
      expect(titles(range)).toEqual(['a5']);
      const select = (await search(env.boardId, { 'cf.team': 'Growth' }).expect(200)).body as Result;
      expect(titles(select).sort()).toEqual(['a2', 'a4']);
      const number = (await search(env.boardId, { 'cf.points.min': '4', 'cf.points.max': '8' }).expect(200))
        .body as Result;
      expect(titles(number).sort()).toEqual(['a2', 'a3']);
    });

    it('applies filters to a text query as well', async () => {
      const env = await seed();
      await addCard(env, { title: 'payment gateway', priority: 'HIGH' });
      await addCard(env, { title: 'payment report', priority: 'LOW' });
      const result = (await search(env.boardId, { q: 'payment', priority: 'HIGH' }).expect(200)).body as Result;
      expect(titles(result)).toEqual(['payment gateway']);
      expect(count(result.facets.priority, 'LOW')).toBe(1);
    });

    it('hides archived cards unless asked', async () => {
      const env = await seed();
      expect(titles((await search(env.boardId).expect(200)).body as Result)).not.toContain('gone');
      expect(titles((await search(env.boardId, { archived: 'true' }).expect(200)).body as Result)).toContain('gone');
    });
  });

  describe('pagination', () => {
    async function many(env: { boardId: string; columnId: string }, count: number, prefix = 'card') {
      for (let index = 0; index < count; index += 1) {
        await addCard(env, {
          title: `${prefix} ${index}`,
          description: 'shared words',
          updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)),
        });
      }
    }

    async function readAll(boardId: string, query: Record<string, string | number>, between?: () => Promise<void>) {
      const seen: string[] = [];
      let cursor: string | null = null;
      let first = true;
      do {
        const result = (await search(boardId, { ...query, limit: 20, ...(cursor ? { cursor } : {}) }).expect(200))
          .body as Result;
        seen.push(...result.items.map((item) => item.card.id));
        cursor = result.nextCursor;
        if (first && between) await between();
        first = false;
      } while (cursor);
      return seen;
    }

    it('walks every card once, newest first, even while cards are added', async () => {
      const env = await setup();
      await many(env, 95);
      const seen = await readAll(env.boardId, {}, async () => {
        for (let index = 0; index < 10; index += 1) await addCard(env, { title: `late ${index}` });
      });
      expect(seen).toHaveLength(95);
      expect(new Set(seen).size).toBe(95);
    });

    it('walks a relevance-sorted result once, even while cards are added', async () => {
      const env = await setup();
      await many(env, 70, 'shared');
      const seen = await readAll(env.boardId, { q: 'shared' }, async () => {
        for (let index = 0; index < 10; index += 1) await addCard(env, { title: `shared late ${index}` });
      });
      expect(seen).toHaveLength(70);
      expect(new Set(seen).size).toBe(70);
    });

    it('rejects a broken cursor and a cursor from another kind of search', async () => {
      const env = await setup();
      await many(env, 30);
      expect((await search(env.boardId, { cursor: 'not-a-cursor' }).expect(400)).body.code).toBe('INVALID_CURSOR');
      const page = (await search(env.boardId, { limit: 10 }).expect(200)).body as Result;
      await search(env.boardId, { q: 'card', cursor: page.nextCursor ?? '' }).expect(400);
    });
  });

  describe('access and input', () => {
    it('allows members only', async () => {
      const env = await setup();
      await search(env.boardId, {}, viewer).expect(200);
      await search(env.boardId, {}, outsider).expect(403);
    });

    it('rejects unknown priorities, ids and custom fields', async () => {
      const env = await setup();
      expect((await search(env.boardId, { priority: 'HUGE' }).expect(400)).body.code).toBe('VALIDATION_FAILED');
      await search(env.boardId, { assignee: 'abc' }).expect(400);
      await search(env.boardId, { 'cf.nothing': 'x' }).expect(400);
    });

    it('never leaks cards from another board', async () => {
      const first = await setup();
      const second = await setup();
      await addCard(second, { title: 'secret payment plan' });
      const result = (await search(first.boardId, { q: 'payment' }).expect(200)).body as Result;
      expect(result.items).toEqual([]);
    });
  });
});
