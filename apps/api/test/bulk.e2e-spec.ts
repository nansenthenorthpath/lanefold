import { INestApplication } from '@nestjs/common';
import { BoardRole } from '@prisma/client';
import request from 'supertest';
import { createBoard, createUser, PASSWORD } from './support/factories';
import { createTestApp, TestApp } from './support/app';

interface Job {
  id: string;
  status: string;
  total: number;
  processed: number;
  changed: number;
  skipped: number;
  background: boolean;
  skippedSample: { cardId: string; title: string | null; reason: string }[];
}

describe('bulk actions', () => {
  let ctx: TestApp;
  let http: INestApplication;
  let owner: { id: string; email: string };
  let editor: { id: string; email: string };
  let viewer: { id: string; email: string };
  let outsider: { id: string; email: string };
  const tokens: Record<string, string> = {};
  const api = () => request(http.getHttpServer());
  const as = (user: { id: string }) => ({ Authorization: `Bearer ${tokens[user.id]}` });

  beforeAll(async () => {
    ctx = await createTestApp([], { worker: true });
    http = ctx.app;
    owner = await createUser(ctx.prisma);
    editor = await createUser(ctx.prisma);
    viewer = await createUser(ctx.prisma);
    outsider = await createUser(ctx.prisma);
    for (const user of [owner, editor, viewer, outsider]) {
      const response = await api().post('/api/auth/login').send({ email: user.email, password: PASSWORD });
      tokens[user.id] = response.body.accessToken;
    }
  }, 120_000);
  afterAll(() => ctx.close());

  async function setup(options: { limitedWip?: number } = {}) {
    const board = await createBoard(ctx.prisma, [
      { userId: owner.id, role: BoardRole.OWNER },
      { userId: editor.id, role: BoardRole.EDITOR },
      { userId: viewer.id, role: BoardRole.VIEWER },
    ]);
    const todo = await ctx.prisma.column.create({ data: { boardId: board.id, name: 'Todo', position: 'F' } });
    const limited = await ctx.prisma.column.create({
      data: { boardId: board.id, name: 'Limited', position: 'M', wipLimit: options.limitedWip ?? null },
    });
    const done = await ctx.prisma.column.create({
      data: { boardId: board.id, name: 'Done', position: 'T', isDone: true },
    });
    const label = await ctx.prisma.label.create({ data: { boardId: board.id, name: 'bug', color: '#dc2626' } });
    return { boardId: board.id, todo: todo.id, limited: limited.id, done: done.id, label: label.id };
  }

  async function seed(env: { boardId: string; todo: string }, count: number, priority: 'LOW' | 'MEDIUM' = 'MEDIUM') {
    const data = Array.from({ length: count }, (_, index) => ({
      boardId: env.boardId,
      columnId: env.todo,
      title: `Card ${index}`,
      position: `p${String(index).padStart(6, '0')}`,
      priority,
    }));
    await ctx.prisma.card.createMany({ data });
    return (
      await ctx.prisma.card.findMany({
        where: { boardId: env.boardId },
        orderBy: { position: 'asc' },
        select: { id: true },
      })
    ).map((card) => card.id);
  }

  const run = (boardId: string, selection: unknown, action: unknown, user = editor) =>
    api().post(`/api/boards/${boardId}/bulk`).set(as(user)).send({ selection, action });

  async function finish(jobId: string): Promise<Job> {
    const deadline = Date.now() + 55_000;
    for (;;) {
      const job = (await api().get(`/api/bulk-jobs/${jobId}`).set(as(editor)).expect(200)).body as Job;
      if (job.status === 'COMPLETED' || job.status === 'FAILED') return job;
      if (Date.now() > deadline) throw new Error(`Bulk job stuck at ${job.processed}/${job.total}`);
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  it('changes assignee, priority and labels of selected cards at once and reports it', async () => {
    const env = await setup();
    const ids = await seed(env, 6);
    const assigned = (
      await run(env.boardId, { ids: ids.slice(0, 4) }, { type: 'assign', assigneeId: owner.id }).expect(201)
    ).body as Job;
    expect(assigned).toMatchObject({ status: 'COMPLETED', total: 4, changed: 4, skipped: 0, background: false });
    expect(await ctx.prisma.card.count({ where: { assigneeId: owner.id } })).toBe(4);

    const again = (
      await run(env.boardId, { ids: ids.slice(0, 6) }, { type: 'assign', assigneeId: owner.id }).expect(201)
    ).body as Job;
    expect(again).toMatchObject({ changed: 2, skipped: 4 });
    expect(new Set(again.skippedSample.map((item) => item.reason))).toEqual(new Set(['UNCHANGED']));

    await run(env.boardId, { ids }, { type: 'priority', priority: 'URGENT' }).expect(201);
    await run(env.boardId, { ids }, { type: 'labels', add: [env.label], remove: [] }).expect(201);
    const labelled = (await run(env.boardId, { ids }, { type: 'labels', add: [env.label], remove: [] }).expect(201))
      .body as Job;
    expect(labelled).toMatchObject({ changed: 0, skipped: 6 });
    expect(await ctx.prisma.cardLabel.count({ where: { labelId: env.label } })).toBe(6);
    await run(env.boardId, { ids: ids.slice(0, 2) }, { type: 'labels', add: [], remove: [env.label] }).expect(201);
    expect(await ctx.prisma.cardLabel.count({ where: { labelId: env.label } })).toBe(4);
  });

  it('writes history for every changed card, marked as a bulk change, and publishes it', async () => {
    const env = await setup();
    const ids = await seed(env, 3);
    await run(env.boardId, { ids }, { type: 'priority', priority: 'HIGH' }).expect(201);
    const history = await ctx.prisma.cardActivity.findMany({ where: { cardId: { in: ids }, kind: 'updated' } });
    expect(history).toHaveLength(3);
    expect(history.every((entry) => entry.source === 'bulk')).toBe(true);
    expect(history[0]?.changes).toMatchObject({ priority: { from: 'MEDIUM', to: 'HIGH' } });
  });

  it('moves what fits under the WIP limit and reports the rest with the reason', async () => {
    const env = await setup({ limitedWip: 3 });
    const ids = await seed(env, 8);
    const job = (await run(env.boardId, { ids }, { type: 'move', columnId: env.limited }).expect(201)).body as Job;
    expect(job).toMatchObject({ status: 'COMPLETED', changed: 3, skipped: 5 });
    expect(new Set(job.skippedSample.map((item) => item.reason))).toEqual(new Set(['WIP_LIMIT_REACHED']));
    expect((await ctx.prisma.column.findUniqueOrThrow({ where: { id: env.limited } })).cardCount).toBe(3);
  });

  it('skips cards that are blocked when moving to a completing column', async () => {
    const env = await setup();
    const ids = await seed(env, 5);
    await ctx.prisma.cardDependency.create({ data: { blockerId: ids[4]!, blockedId: ids[1]!, boardId: env.boardId } });
    const job = (await run(env.boardId, { ids: ids.slice(0, 3) }, { type: 'move', columnId: env.done }).expect(201))
      .body as Job;
    expect(job).toMatchObject({ changed: 2, skipped: 1 });
    expect(job.skippedSample[0]).toMatchObject({ cardId: ids[1], reason: 'BLOCKED_BY_OPEN_CARDS' });
  });

  it('archives and restores in bulk and reports cards in the wrong state', async () => {
    const env = await setup();
    const ids = await seed(env, 10);
    await run(env.boardId, { ids: ids.slice(0, 5) }, { type: 'archive' }).expect(201);
    expect(await ctx.prisma.card.count({ where: { boardId: env.boardId, archivedAt: { not: null } } })).toBe(5);
    const mixed = (await run(env.boardId, { ids }, { type: 'restore' }).expect(201)).body as Job;
    expect(mixed).toMatchObject({ changed: 5, skipped: 5 });
    expect(new Set(mixed.skippedSample.map((item) => item.reason))).toEqual(new Set(['NOT_ARCHIVED']));
    const edit = (await run(env.boardId, { ids: ids.slice(0, 1) }, { type: 'archive' }).expect(201)).body as Job;
    const refused = (
      await run(env.boardId, { ids: ids.slice(0, 1) }, { type: 'priority', priority: 'LOW' }).expect(201)
    ).body as Job;
    expect(edit.changed).toBe(1);
    expect(refused.skippedSample[0]?.reason).toBe('ARCHIVED');
  });

  it('selects every card that matches a filter, including thousands, and runs it in the background with progress', async () => {
    const env = await setup();
    await seed(env, 700, 'LOW');
    await ctx.prisma.card.createMany({
      data: Array.from({ length: 20 }, (_, index) => ({
        boardId: env.boardId,
        columnId: env.todo,
        title: `Other ${index}`,
        position: `q${String(index).padStart(6, '0')}`,
        priority: 'MEDIUM' as const,
      })),
    });
    const queued = (
      await run(env.boardId, { filter: { priority: 'LOW' } }, { type: 'assign', assigneeId: editor.id }).expect(201)
    ).body as Job;
    expect(queued).toMatchObject({ total: 700, background: true });
    expect(['QUEUED', 'RUNNING', 'COMPLETED']).toContain(queued.status);
    const done = await finish(queued.id);
    expect(done).toMatchObject({ status: 'COMPLETED', processed: 700, changed: 700, skipped: 0 });
    expect(await ctx.prisma.card.count({ where: { boardId: env.boardId, assigneeId: editor.id } })).toBe(700);
    const note = await ctx.prisma.notification.findFirst({ where: { userId: editor.id, kind: 'SYSTEM' } });
    expect(note?.summary).toMatchObject({ kind: 'bulk', changed: 700 });
  }, 120_000);

  it('handles 1,000 cards where some moves are impossible: only the allowed ones change and the report is exact', async () => {
    const env = await setup({ limitedWip: 400 });
    const ids = await seed(env, 1000);
    const job = (await run(env.boardId, { ids }, { type: 'move', columnId: env.limited }).expect(201)).body as Job;
    expect(job).toMatchObject({ total: 1000, background: true });
    const done = await finish(job.id);
    expect(done).toMatchObject({ status: 'COMPLETED', changed: 400, skipped: 600 });
    expect(done.skippedSample.every((item) => item.reason === 'WIP_LIMIT_REACHED')).toBe(true);
    expect((await ctx.prisma.column.findUniqueOrThrow({ where: { id: env.limited } })).cardCount).toBe(400);
    expect(await ctx.prisma.card.count({ where: { boardId: env.boardId, columnId: env.limited } })).toBe(400);
    expect(await ctx.prisma.card.count({ where: { boardId: env.boardId, columnId: env.todo } })).toBe(600);

    const page1 = (
      await api().get(`/api/bulk-jobs/${job.id}/skipped`).query({ limit: 200 }).set(as(editor)).expect(200)
    ).body as { items: unknown[]; nextCursor: string | null };
    expect(page1.items).toHaveLength(200);
    expect(page1.nextCursor).not.toBeNull();
  }, 120_000);

  it('rejects bad requests, foreign targets and empty selections', async () => {
    const env = await setup();
    const other = await setup();
    const ids = await seed(env, 2);
    expect((await run(env.boardId, { ids }, { type: 'explode' }).expect(400)).body.code).toBe('VALIDATION_FAILED');
    expect((await run(env.boardId, { ids }, { type: 'move', columnId: other.todo }).expect(422)).body.code).toBe(
      'REFERENCE_INVALID',
    );
    expect((await run(env.boardId, { ids }, { type: 'assign', assigneeId: outsider.id }).expect(422)).body.code).toBe(
      'REFERENCE_INVALID',
    );
    expect(
      (await run(env.boardId, { filter: { priority: 'URGENT' } }, { type: 'archive' }).expect(422)).body.code,
    ).toBe('EMPTY_SELECTION');
  });

  it('treats cards of another board as not found and never touches them', async () => {
    const env = await setup();
    const other = await setup();
    const foreign = await seed(other, 1);
    const job = (await run(env.boardId, { ids: foreign }, { type: 'priority', priority: 'URGENT' }).expect(201))
      .body as Job;
    expect(job.skippedSample[0]?.reason).toBe('NOT_FOUND');
    expect((await ctx.prisma.card.findUniqueOrThrow({ where: { id: foreign[0]! } })).priority).toBe('MEDIUM');
  });

  it('forbids viewers and outsiders and lets only members read a job', async () => {
    const env = await setup();
    const ids = await seed(env, 1);
    await run(env.boardId, { ids }, { type: 'archive' }, viewer).expect(403);
    await run(env.boardId, { ids }, { type: 'archive' }, outsider).expect(403);
    const job = (await run(env.boardId, { ids }, { type: 'priority', priority: 'LOW' }).expect(201)).body as Job;
    await api().get(`/api/bulk-jobs/${job.id}`).set(as(viewer)).expect(200);
    await api().get(`/api/bulk-jobs/${job.id}`).set(as(outsider)).expect(403);
  });
});
