import { INestApplication } from '@nestjs/common';
import { BoardRole } from '@prisma/client';
import request from 'supertest';
import { AutomationExecutor } from '../src/automation/automation.executor';
import { AutomationScheduler } from '../src/automation/automation.scheduler';
import { Mail } from '../src/mail/mail.service';
import { createBoard, createUser, PASSWORD } from './support/factories';
import { createTestApp, TestApp } from './support/app';
import { FakeClock } from './support/fake-clock';

class FakeMail {
  sent: Mail[] = [];
  async send(mail: Mail): Promise<void> {
    this.sent.push(mail);
  }
}

describe('automations', () => {
  let ctx: TestApp;
  let http: INestApplication;
  const mail = new FakeMail();
  const clock = new FakeClock(new Date('2026-12-15T12:00:00Z'));
  let owner: { id: string; email: string };
  let editor: { id: string; email: string };
  const tokens: Record<string, string> = {};
  const api = () => request(http.getHttpServer());
  const as = (user: { id: string }) => ({ Authorization: `Bearer ${tokens[user.id]}` });

  beforeAll(async () => {
    ctx = await createTestApp([], { worker: true, mail, clock });
    http = ctx.app;
    owner = await createUser(ctx.prisma, 'Olena Owner');
    editor = await createUser(ctx.prisma, 'Eddie Editor');
    for (const user of [owner, editor]) {
      const response = await api().post('/api/auth/login').send({ email: user.email, password: PASSWORD });
      tokens[user.id] = response.body.accessToken;
    }
  }, 120_000);
  afterAll(() => ctx.close());

  async function setup(options: { doneLimit?: number } = {}) {
    const board = await createBoard(ctx.prisma, [
      { userId: owner.id, role: BoardRole.OWNER },
      { userId: editor.id, role: BoardRole.EDITOR },
    ]);
    const todo = await ctx.prisma.column.create({ data: { boardId: board.id, name: 'Todo', position: 'F' } });
    const doing = await ctx.prisma.column.create({ data: { boardId: board.id, name: 'Doing', position: 'M' } });
    const done = await ctx.prisma.column.create({
      data: { boardId: board.id, name: 'Done', position: 'T', isDone: true, wipLimit: options.doneLimit ?? null },
    });
    const label = await ctx.prisma.label.create({ data: { boardId: board.id, name: 'in-progress', color: '#0284c7' } });
    return { boardId: board.id, todo: todo.id, doing: doing.id, done: done.id, label: label.id };
  }

  let counter = 0;
  const card = async (
    env: { boardId: string },
    columnId: string,
    title: string,
    data: Record<string, unknown> = {},
  ) => {
    counter += 1;
    return ctx.prisma.card.create({
      data: { boardId: env.boardId, columnId, title, position: `p${String(counter).padStart(6, '0')}`, ...data },
    });
  };
  const rule = (boardId: string, body: Record<string, unknown>, user = owner) =>
    api().post(`/api/boards/${boardId}/automations`).set(as(user)).send(body);

  async function waitFor<T>(read: () => Promise<T | null | false | undefined>, label: string, ms = 20_000): Promise<T> {
    const deadline = Date.now() + ms;
    for (;;) {
      const value = await read();
      if (value) return value;
      if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }
  const runsOf = (boardId: string) =>
    ctx.prisma.automationRun.findMany({ where: { boardId }, orderBy: { createdAt: 'asc' } });
  const settled = async (boardId: string, count: number) =>
    waitFor(async () => {
      const runs = await runsOf(boardId);
      return runs.length >= count && runs.every((run) => !['QUEUED', 'RUNNING'].includes(run.status)) ? runs : null;
    }, `${count} finished runs`);

  it('removes a label and checks every checklist item when a card is moved to Done, in the background', async () => {
    const env = await setup();
    await rule(env.boardId, {
      name: 'Wrap up',
      trigger: { type: 'card.moved', columnId: env.done },
      actions: [{ type: 'removeLabel', labelId: env.label }, { type: 'checkAllChecklist' }],
    }).expect(201);
    const target = await card(env, env.doing, 'Finish me');
    await ctx.prisma.cardLabel.create({ data: { cardId: target.id, labelId: env.label, boardId: env.boardId } });
    for (const text of ['a', 'b', 'c'])
      await ctx.prisma.checklistItem.create({
        data: { cardId: target.id, boardId: env.boardId, text, position: text },
      });

    await api().post(`/api/cards/${target.id}/move`).set(as(editor)).send({ columnId: env.done }).expect(200);
    const [run] = await settled(env.boardId, 1);
    expect(run).toMatchObject({ status: 'SUCCESS', depth: 0, ruleName: 'Wrap up' });
    expect(await ctx.prisma.cardLabel.count({ where: { cardId: target.id } })).toBe(0);
    expect(await ctx.prisma.checklistItem.count({ where: { cardId: target.id, done: false } })).toBe(0);

    const history = await ctx.prisma.cardActivity.findMany({
      where: { cardId: target.id, source: 'automation: Wrap up' },
    });
    expect(history.length).toBeGreaterThanOrEqual(2);
    expect(history.every((entry) => entry.actorId === null)).toBe(true);
  });

  it('answers the move before the rule runs: the rule is queued, not executed inside the request', async () => {
    const env = await setup();
    await rule(env.boardId, {
      name: 'Slow path',
      trigger: { type: 'card.moved' },
      actions: [{ type: 'priority', priority: 'URGENT' }],
    }).expect(201);
    const target = await card(env, env.todo, 'Quick');
    await api().post(`/api/cards/${target.id}/move`).set(as(editor)).send({ columnId: env.doing }).expect(200);
    const created = await ctx.prisma.automationRun.findFirst({ where: { boardId: env.boardId } });
    expect(created).not.toBeNull();
    await settled(env.boardId, 1);
    expect((await ctx.prisma.card.findUniqueOrThrow({ where: { id: target.id } })).priority).toBe('URGENT');
  });

  it('stops two rules that trigger each other at five steps and records the stop as an error', async () => {
    const env = await setup();
    await rule(env.boardId, {
      name: 'Ping',
      trigger: { type: 'card.moved', columnId: env.done },
      actions: [{ type: 'move', columnId: env.todo }],
    }).expect(201);
    await rule(env.boardId, {
      name: 'Pong',
      trigger: { type: 'card.moved', columnId: env.todo },
      actions: [{ type: 'move', columnId: env.done }],
    }).expect(201);
    const target = await card(env, env.doing, 'Bouncing');
    await api().post(`/api/cards/${target.id}/move`).set(as(editor)).send({ columnId: env.done }).expect(200);

    const runs = await waitFor(async () => {
      const all = await runsOf(env.boardId);
      return all.some((run) => run.depth === 6) && all.every((run) => !['QUEUED', 'RUNNING'].includes(run.status))
        ? all
        : null;
    }, 'the chain to stop');
    expect(Math.max(...runs.map((run) => run.depth))).toBe(6);
    const executed = runs.filter((run) => run.status === 'SUCCESS');
    expect(executed.map((run) => run.depth).sort()).toEqual([0, 1, 2, 3, 4, 5]);
    const stopped = runs.find((run) => run.depth === 6);
    expect(stopped).toMatchObject({ status: 'FAILED' });
    expect(stopped?.error).toContain('deeper than 5');
    await new Promise((resolve) => setTimeout(resolve, 800));
    expect((await runsOf(env.boardId)).length).toBe(runs.length);
    const note = await ctx.prisma.notification.findFirst({
      where: { userId: owner.id, boardId: env.boardId, kind: 'SYSTEM' },
    });
    expect(note?.summary).toMatchObject({ kind: 'automation_failed' });
  });

  it('fires the deadline rule once, for the latest deadline, and sends the e-mail', async () => {
    const env = await setup();
    const assignee = await createUser(ctx.prisma, 'Ann Assignee');
    await ctx.prisma.boardMember.create({ data: { boardId: env.boardId, userId: assignee.id, role: 'EDITOR' } });
    await rule(env.boardId, {
      name: 'Overdue',
      trigger: { type: 'deadline.reached' },
      conditions: [{ field: 'inDoneColumn', op: 'is', value: false }],
      actions: [
        { type: 'priority', priority: 'URGENT' },
        { type: 'email', to: 'assignee', subject: 'Card overdue', body: 'Please take a look' },
      ],
    }).expect(201);
    const target = await card(env, env.doing, 'Late card', {
      assigneeId: assignee.id,
      deadline: new Date('2026-12-30T00:00:00Z'),
    });
    const scheduler = ctx.app.get(AutomationScheduler);

    clock.set(new Date('2026-12-15T12:00:00Z'));
    for (const [index, deadline] of [
      '2026-12-15T11:00:00Z',
      '2026-12-15T11:30:00Z',
      '2026-12-15T11:45:00Z',
    ].entries()) {
      await api()
        .patch(`/api/cards/${target.id}`)
        .set(as(owner))
        .send({ version: index + 1, deadline })
        .expect(200);
    }
    const first = await scheduler.sweep();
    expect(first.created).toBe(1);
    const [run] = await settled(env.boardId, 1);
    expect(run?.status).toBe('SUCCESS');
    expect(run?.eventKey).toBe(`deadline:${target.id}:2026-12-15T11:45:00.000Z`);
    expect((await ctx.prisma.card.findUniqueOrThrow({ where: { id: target.id } })).priority).toBe('URGENT');
    expect(mail.sent.filter((message) => message.subject === 'Card overdue')).toEqual([
      expect.objectContaining({ to: assignee.email }),
    ]);

    expect((await scheduler.sweep()).created).toBe(0);
    expect((await runsOf(env.boardId)).length).toBe(1);
  });

  it('does not fire for a future deadline until it passes, and skips cards that are in Done', async () => {
    const env = await setup();
    await rule(env.boardId, {
      name: 'Overdue',
      trigger: { type: 'deadline.reached' },
      conditions: [{ field: 'inDoneColumn', op: 'is', value: false }],
      actions: [{ type: 'priority', priority: 'URGENT' }],
    }).expect(201);
    const later = await card(env, env.doing, 'Later', { deadline: new Date('2026-12-16T10:00:00Z') });
    const finished = await card(env, env.done, 'Finished', { deadline: new Date('2026-12-15T09:00:00Z') });
    const scheduler = ctx.app.get(AutomationScheduler);
    clock.set(new Date('2026-12-15T12:00:00Z'));
    expect((await scheduler.sweep()).created).toBe(1);
    const runs = await settled(env.boardId, 1);
    expect(runs[0]).toMatchObject({ status: 'SKIPPED', cardId: finished.id });
    clock.set(new Date('2026-12-16T10:00:30Z'));
    expect((await scheduler.sweep()).created).toBe(1);
    await settled(env.boardId, 2);
    expect((await ctx.prisma.card.findUniqueOrThrow({ where: { id: later.id } })).priority).toBe('URGENT');
  });

  it('skips a deadline run whose deadline was moved before it executed', async () => {
    const env = await setup();
    const created = await rule(env.boardId, {
      name: 'Overdue',
      trigger: { type: 'deadline.reached' },
      actions: [{ type: 'priority', priority: 'URGENT' }],
    }).expect(201);
    const target = await card(env, env.doing, 'Moved deadline', { deadline: new Date('2026-12-30T00:00:00Z') });
    const stored = await ctx.prisma.automationRule.findUniqueOrThrow({ where: { id: created.body.id } });
    const run = await ctx.prisma.automationRun.create({
      data: {
        ruleId: stored.id,
        boardId: env.boardId,
        cardId: target.id,
        cardTitle: target.title,
        ruleName: stored.name,
        rule: { name: stored.name, trigger: stored.trigger, conditions: [], actions: stored.actions },
        triggerType: 'deadline.reached',
        eventKey: `deadline:${target.id}:2026-12-14T00:00:00.000Z`,
        status: 'QUEUED',
      },
    });
    await ctx.app.get(AutomationExecutor).run(run.id);
    expect(await ctx.prisma.automationRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({
      status: 'SKIPPED',
      error: 'The deadline was changed',
    });
    expect((await ctx.prisma.card.findUniqueOrThrow({ where: { id: target.id } })).priority).toBe('MEDIUM');
  });

  it('never runs the same event twice and continues after a partial run without repeating done actions', async () => {
    const env = await setup();
    const created = await rule(env.boardId, {
      name: 'Two steps',
      trigger: { type: 'card.created' },
      actions: [
        { type: 'comment', body: 'Welcome' },
        { type: 'priority', priority: 'HIGH' },
      ],
    }).expect(201);
    const target = await card(env, env.todo, 'Retry me');
    const stored = await ctx.prisma.automationRule.findUniqueOrThrow({ where: { id: created.body.id } });
    const data = {
      ruleId: stored.id,
      boardId: env.boardId,
      cardId: target.id,
      cardTitle: target.title,
      ruleName: stored.name,
      rule: { name: stored.name, trigger: stored.trigger, conditions: [], actions: stored.actions },
      triggerType: 'card.created',
      eventKey: 'card.created:manual-event',
    };
    await ctx.prisma.automationRun.create({ data: { ...data, results: [{ type: 'comment', ok: true }] } });
    await expect(ctx.prisma.automationRun.create({ data })).rejects.toThrow();
    const run = await ctx.prisma.automationRun.findFirstOrThrow({ where: { eventKey: 'card.created:manual-event' } });
    const executor = ctx.app.get(AutomationExecutor);
    await executor.run(run.id);
    await executor.run(run.id);
    expect(await ctx.prisma.comment.count({ where: { cardId: target.id } })).toBe(0);
    expect((await ctx.prisma.card.findUniqueOrThrow({ where: { id: target.id } })).priority).toBe('HIGH');
    expect((await ctx.prisma.automationRun.findUniqueOrThrow({ where: { id: run.id } })).status).toBe('SUCCESS');
  });

  it('picks up a run that was left queued, for example after Redis or the worker was down', async () => {
    const env = await setup();
    const created = await rule(env.boardId, {
      name: 'Late pickup',
      trigger: { type: 'card.created' },
      actions: [{ type: 'priority', priority: 'LOW' }],
    }).expect(201);
    const target = await card(env, env.todo, 'Forgotten');
    const stored = await ctx.prisma.automationRule.findUniqueOrThrow({ where: { id: created.body.id } });
    const old = new Date(clock.now().getTime() - 5 * 60_000);
    await ctx.prisma.automationRun.create({
      data: {
        ruleId: stored.id,
        boardId: env.boardId,
        cardId: target.id,
        cardTitle: target.title,
        ruleName: stored.name,
        rule: { name: stored.name, trigger: stored.trigger, conditions: [], actions: stored.actions },
        triggerType: 'card.created',
        eventKey: 'card.created:forgotten',
        createdAt: old,
        status: 'QUEUED',
      },
    });
    const result = await ctx.app.get(AutomationScheduler).sweep();
    expect(result.requeued).toBeGreaterThanOrEqual(1);
    await settled(env.boardId, 1);
    expect((await ctx.prisma.card.findUniqueOrThrow({ where: { id: target.id } })).priority).toBe('LOW');
  });

  it('shows a failure in the log and tells the owner, without failing silently', async () => {
    const env = await setup({ doneLimit: 1 });
    await card(env, env.done, 'Occupant');
    const created = await rule(env.boardId, {
      name: 'Auto finish',
      trigger: { type: 'card.created' },
      actions: [
        { type: 'priority', priority: 'HIGH' },
        { type: 'move', columnId: env.done },
      ],
    }).expect(201);
    await api()
      .post(`/api/boards/${env.boardId}/cards`)
      .set(as(editor))
      .send({ title: 'New one', columnId: env.todo })
      .expect(201);
    const [run] = await settled(env.boardId, 1);
    expect(run).toMatchObject({ status: 'FAILED' });
    expect(run?.error).toContain('at most 1 cards');
    expect((run?.results as { ok: boolean }[]).map((entry) => entry.ok)).toEqual([true, false]);
    const note = await ctx.prisma.notification.findFirst({
      where: { userId: owner.id, boardId: env.boardId, kind: 'SYSTEM' },
    });
    expect(note?.summary).toMatchObject({ kind: 'automation_failed', ruleName: 'Auto finish' });

    const log = await api()
      .get(`/api/boards/${env.boardId}/automation-runs`)
      .query({ status: 'FAILED', ruleId: created.body.id })
      .set(as(owner))
      .expect(200);
    expect(log.body.items).toHaveLength(1);
    expect(log.body.items[0]).toMatchObject({ ruleName: 'Auto finish', cardTitle: 'New one', status: 'FAILED' });
    const none = await api()
      .get(`/api/boards/${env.boardId}/automation-runs`)
      .query({ status: 'SUCCESS' })
      .set(as(owner))
      .expect(200);
    expect(none.body.items).toEqual([]);
  });

  it('fails clearly when the e-mail has nobody to go to', async () => {
    const env = await setup();
    await rule(env.boardId, {
      name: 'Mail',
      trigger: { type: 'card.created' },
      actions: [{ type: 'email', to: 'assignee', subject: 'Hi', body: 'There' }],
    }).expect(201);
    await api()
      .post(`/api/boards/${env.boardId}/cards`)
      .set(as(editor))
      .send({ title: 'Unassigned', columnId: env.todo })
      .expect(201);
    const [run] = await settled(env.boardId, 1);
    expect(run).toMatchObject({ status: 'FAILED' });
    expect(run?.error).toContain('no assignee');
  });

  it('does not run a disabled rule and lets a running rule finish with the version it started with', async () => {
    const env = await setup();
    const created = await rule(env.boardId, {
      name: 'Toggle',
      trigger: { type: 'card.created' },
      actions: [{ type: 'priority', priority: 'URGENT' }],
    }).expect(201);
    await api().patch(`/api/automations/${created.body.id}`).set(as(owner)).send({ enabled: false }).expect(200);
    await api()
      .post(`/api/boards/${env.boardId}/cards`)
      .set(as(editor))
      .send({ title: 'Ignored', columnId: env.todo })
      .expect(201);
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(await runsOf(env.boardId)).toEqual([]);

    await api().patch(`/api/automations/${created.body.id}`).set(as(owner)).send({ enabled: true }).expect(200);
    const target = await card(env, env.todo, 'Snapshot');
    const stored = await ctx.prisma.automationRule.findUniqueOrThrow({ where: { id: created.body.id } });
    const run = await ctx.prisma.automationRun.create({
      data: {
        ruleId: stored.id,
        boardId: env.boardId,
        cardId: target.id,
        cardTitle: target.title,
        ruleName: stored.name,
        rule: {
          name: stored.name,
          trigger: stored.trigger,
          conditions: [],
          actions: [{ type: 'priority', priority: 'LOW' }],
        },
        triggerType: 'card.created',
        eventKey: 'card.created:snapshot',
        status: 'QUEUED',
      },
    });
    await api()
      .patch(`/api/automations/${created.body.id}`)
      .set(as(owner))
      .send({ actions: [{ type: 'priority', priority: 'HIGH' }] })
      .expect(200);
    await ctx.app.get(AutomationExecutor).run(run.id);
    expect((await ctx.prisma.card.findUniqueOrThrow({ where: { id: target.id } })).priority).toBe('LOW');
  });

  it('reacts to field changes of the chosen field only, and to created cards', async () => {
    const env = await setup();
    await rule(env.boardId, {
      name: 'Priority watch',
      trigger: { type: 'card.field_changed', field: 'priority' },
      actions: [{ type: 'comment', body: 'Priority changed' }],
    }).expect(201);
    const target = await card(env, env.todo, 'Watched');
    await api().patch(`/api/cards/${target.id}`).set(as(editor)).send({ version: 1, title: 'Renamed' }).expect(200);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(await runsOf(env.boardId)).toEqual([]);
    await api().patch(`/api/cards/${target.id}`).set(as(editor)).send({ version: 2, priority: 'URGENT' }).expect(200);
    await settled(env.boardId, 1);
    const comments = await ctx.prisma.comment.findMany({ where: { cardId: target.id } });
    expect(comments).toHaveLength(1);
    expect(comments[0]).toMatchObject({ authorId: null, systemLabel: 'automation: Priority watch' });
  });

  it('lets only the owner manage rules, validates them and checks that references belong to the board', async () => {
    const env = await setup();
    const other = await setup();
    const valid = {
      name: 'Valid',
      trigger: { type: 'card.created' },
      actions: [{ type: 'priority', priority: 'LOW' }],
    };
    await rule(env.boardId, valid, editor).expect(403);
    await api().get(`/api/boards/${env.boardId}/automations`).set(as(editor)).expect(403);
    expect((await rule(env.boardId, { ...valid, actions: [] }).expect(400)).body.code).toBe('VALIDATION_FAILED');
    expect((await rule(env.boardId, { ...valid, trigger: { type: 'nope' } }).expect(400)).body.code).toBe(
      'VALIDATION_FAILED',
    );
    expect(
      (await rule(env.boardId, { ...valid, actions: [{ type: 'move', columnId: other.todo }] }).expect(422)).body.code,
    ).toBe('REFERENCE_INVALID');
    const created = (await rule(env.boardId, valid).expect(201)).body;
    expect((await api().get(`/api/boards/${env.boardId}/automations`).set(as(owner)).expect(200)).body).toHaveLength(1);
    await api().patch(`/api/automations/${created.id}`).set(as(editor)).send({ name: 'x' }).expect(403);
    await api().delete(`/api/automations/${created.id}`).set(as(editor)).expect(403);
    await api().delete(`/api/automations/${created.id}`).set(as(owner)).expect(204);
  });
});
