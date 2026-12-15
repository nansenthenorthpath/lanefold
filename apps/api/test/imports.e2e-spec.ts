import { INestApplication } from '@nestjs/common';
import { BoardRole } from '@prisma/client';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { createBoard, createUser, PASSWORD } from './support/factories';
import { createTestApp, TestApp } from './support/app';

interface Imp {
  id: string;
  status: string;
  headers: string[];
  preview: string[][];
  totalRows: number | null;
  processedRows: number;
  created: number;
  updated: number;
  unchanged: number;
  failed: number;
  percent: number;
}

describe('csv import and export', () => {
  let ctx: TestApp;
  let http: INestApplication;
  const directory = mkdtempSync(join(tmpdir(), 'lanefold-import-'));
  let owner: { id: string; email: string };
  let editor: { id: string; email: string };
  let viewer: { id: string; email: string };
  const tokens: Record<string, string> = {};
  const api = () => request(http.getHttpServer());
  const as = (user: { id: string }) => ({ Authorization: `Bearer ${tokens[user.id]}` });

  beforeAll(async () => {
    process.env.UPLOAD_DIR = join(directory, 'uploads');
    ctx = await createTestApp([], { worker: true });
    http = ctx.app;
    owner = await createUser(ctx.prisma, 'Olena Owner');
    editor = await createUser(ctx.prisma, 'Eddie Editor');
    viewer = await createUser(ctx.prisma, 'Vera Viewer');
    for (const user of [owner, editor, viewer]) {
      const response = await api().post('/api/auth/login').send({ email: user.email, password: PASSWORD });
      tokens[user.id] = response.body.accessToken;
    }
  }, 120_000);
  afterAll(() => ctx.close());

  async function setup(options: { doneLimit?: number } = {}) {
    const board = await createBoard(ctx.prisma, [
      { userId: owner.id, role: BoardRole.OWNER },
      { userId: editor.id, role: BoardRole.EDITOR },
      { userId: viewer.id, role: BoardRole.VIEWER },
    ]);
    const todo = await ctx.prisma.column.create({ data: { boardId: board.id, name: 'Todo', position: 'F' } });
    const done = await ctx.prisma.column.create({
      data: { boardId: board.id, name: 'Done', position: 'T', wipLimit: options.doneLimit ?? null },
    });
    await ctx.prisma.label.create({ data: { boardId: board.id, name: 'bug', color: '#dc2626' } });
    await ctx.prisma.customField.create({ data: { boardId: board.id, key: 'points', name: 'Points', type: 'NUMBER' } });
    return { boardId: board.id, todo: todo.id, done: done.id };
  }

  const HEADER = 'Key,Title,Description,Status,Owner,Priority,Due,Tags,Points';
  const MAPPING = {
    title: 'Title',
    description: 'Description',
    column: 'Status',
    assignee: 'Owner',
    priority: 'Priority',
    deadline: 'Due',
    labels: 'Tags',
    externalId: 'Key',
    custom: { points: 'Points' },
  };

  function write(name: string, lines: string[]): string {
    const path = join(directory, name);
    writeFileSync(path, `${HEADER}\n${lines.join('\n')}\n`);
    return path;
  }

  function row(index: number, bad = false, title = `Task ${index}`): string {
    const kind = index % 3;
    const columns = ['Todo', 'Done'];
    const fields = [
      `K-${index}`,
      title,
      `Description ${index}`,
      columns[index % 2],
      editor.email,
      ['low', 'medium', 'high', 'urgent'][index % 4],
      '2026-12-31',
      'bug',
      String((index % 13) + 1),
    ];
    if (bad) {
      if (kind === 0) fields[1] = '';
      else if (kind === 1) fields[5] = 'huge';
      else fields[3] = 'Nowhere';
    }
    return fields.join(',');
  }

  const upload = (boardId: string, path: string, user = owner) =>
    api().post(`/api/boards/${boardId}/imports`).set(as(user)).attach('file', path);
  const start = (id: string, body: Record<string, unknown>, user = owner) =>
    api().post(`/api/imports/${id}/start`).set(as(user)).send(body);

  async function waitFor(id: string, done: (imp: Imp) => boolean, ms = 240_000): Promise<Imp> {
    const deadline = Date.now() + ms;
    for (;;) {
      const imp = (await api().get(`/api/imports/${id}`).set(as(owner)).expect(200)).body as Imp;
      if (done(imp)) return imp;
      if (Date.now() > deadline) throw new Error(`Import stuck at ${imp.processedRows}/${imp.totalRows}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  const finished = (imp: Imp) => ['COMPLETED', 'FAILED', 'CANCELLED', 'ROLLED_BACK'].includes(imp.status);

  it('previews the first rows and accepts a mapping', async () => {
    const env = await setup();
    const path = write(
      'preview.csv',
      Array.from({ length: 30 }, (_, index) => row(index)),
    );
    const uploaded = (await upload(env.boardId, path).expect(201)).body as Imp;
    expect(uploaded).toMatchObject({ status: 'UPLOADED', headers: HEADER.split(',') });
    expect(uploaded.preview).toHaveLength(20);
    expect(uploaded.preview[0]?.[1]).toBe('Task 0');
  });

  it('imports 50,000 rows with 1,000 bad ones, reports exactly which, and a repeat with updates makes no duplicates', async () => {
    const env = await setup();
    const lines = Array.from({ length: 50_000 }, (_, index) => row(index, index % 50 === 7));
    const path = write('big.csv', lines);
    const uploaded = (await upload(env.boardId, path).expect(201)).body as Imp;
    const heapBefore = process.memoryUsage().heapUsed;
    let peak = heapBefore;
    const sampler = setInterval(() => (peak = Math.max(peak, process.memoryUsage().heapUsed)), 200);
    const started = (await start(uploaded.id, { mapping: MAPPING, updateExisting: false }).expect(200)).body as Imp;
    expect(started).toMatchObject({ totalRows: 50_000, status: 'QUEUED' });

    const progress: number[] = [];
    const done = await waitFor(uploaded.id, (imp) => {
      progress.push(imp.percent);
      return finished(imp);
    });
    clearInterval(sampler);
    expect(done).toMatchObject({
      status: 'COMPLETED',
      processedRows: 50_000,
      created: 49_000,
      failed: 1_000,
      percent: 100,
    });
    expect(progress.some((value) => value > 0 && value < 100)).toBe(true);
    expect(peak - heapBefore).toBeLessThan(400 * 1024 * 1024);

    expect(await ctx.prisma.card.count({ where: { boardId: env.boardId } })).toBe(49_000);
    const column = await ctx.prisma.column.findMany({ where: { boardId: env.boardId } });
    expect(column.reduce((sum, item) => sum + item.cardCount, 0)).toBe(49_000);
    const sample = await ctx.prisma.card.findFirstOrThrow({ where: { boardId: env.boardId, externalId: 'K-1' } });
    expect(sample).toMatchObject({ title: 'Task 1', priority: 'MEDIUM', importId: uploaded.id });
    expect(sample.custom).toEqual({ points: 2 });

    const errors = (
      await api().get(`/api/imports/${uploaded.id}/errors`).query({ limit: 200 }).set(as(owner)).expect(200)
    ).body as {
      items: { row: number; field: string; reason: string; values: string[] }[];
      total: number;
      nextCursor: string | null;
    };
    expect(errors.total).toBe(1_000);
    expect(errors.items).toHaveLength(200);
    expect(errors.nextCursor).not.toBeNull();
    expect(errors.items[0]).toMatchObject({ row: 9 });
    expect(['title', 'priority', 'column']).toContain(errors.items[0]?.field);
    expect(errors.items[0]?.values[0]).toBe('K-7');

    const csv = (await api().get(`/api/imports/${uploaded.id}/errors.csv`).set(as(owner)).expect(200)).text;
    const errorLines = csv.trim().split('\n');
    expect(errorLines).toHaveLength(1_001);
    expect(errorLines[0]).toContain('row,field,reason,Key,Title');

    const again = (await upload(env.boardId, path).expect(201)).body as Imp;
    await start(again.id, { mapping: MAPPING, updateExisting: true }).expect(200);
    const repeat = await waitFor(again.id, finished);
    expect(repeat).toMatchObject({ status: 'COMPLETED', created: 0, updated: 0, unchanged: 49_000, failed: 1_000 });
    expect(await ctx.prisma.card.count({ where: { boardId: env.boardId } })).toBe(49_000);

    const edited = lines.length
      ? write(
          'edited.csv',
          Array.from({ length: 50_000 }, (_, index) =>
            row(index, index % 50 === 7, index < 100 && index % 50 !== 7 ? `Renamed ${index}` : `Task ${index}`),
          ),
        )
      : path;
    const third = (await upload(env.boardId, edited).expect(201)).body as Imp;
    await start(third.id, { mapping: MAPPING, updateExisting: true }).expect(200);
    const updated = await waitFor(third.id, finished);
    expect(updated).toMatchObject({ status: 'COMPLETED', created: 0, updated: 98, unchanged: 48_902 });
    expect((await ctx.prisma.card.findFirstOrThrow({ where: { boardId: env.boardId, externalId: 'K-1' } })).title).toBe(
      'Renamed 1',
    );
    expect(await ctx.prisma.card.count({ where: { boardId: env.boardId } })).toBe(49_000);

    const exported = await api()
      .get(`/api/boards/${env.boardId}/export.csv`)
      .set(as(viewer))
      .buffer(true)
      .parse((res, callback) => {
        let size = 0;
        let rows = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          for (const byte of chunk) if (byte === 10) rows += 1;
        });
        res.on('end', () => callback(null, { size, rows }));
      });
    expect(exported.status).toBe(200);
    expect(exported.headers['content-type']).toContain('text/csv');
    expect((exported.body as { rows: number }).rows).toBe(49_001);
  }, 600_000);

  it('exports only what the filter selects and defuses formulas', async () => {
    const env = await setup();
    await ctx.prisma.card.createMany({
      data: [
        {
          boardId: env.boardId,
          columnId: env.todo,
          title: '=HYPERLINK("http://evil")',
          position: 'a1',
          priority: 'HIGH',
        },
        { boardId: env.boardId, columnId: env.todo, title: '+SUM(1,1)', position: 'a2', priority: 'LOW' },
        { boardId: env.boardId, columnId: env.todo, title: 'Plain', position: 'a3', priority: 'HIGH' },
      ],
    });
    const response = await api()
      .get(`/api/boards/${env.boardId}/export.csv`)
      .query({ priority: 'HIGH' })
      .set(as(owner))
      .expect(200);
    expect(response.text).toContain("'=HYPERLINK");
    expect(response.text).toContain('Plain');
    expect(response.text).not.toContain('SUM');
    expect(response.text).not.toMatch(/(^|,)=HYPERLINK/m);
    const outsider = await createUser(ctx.prisma);
    const login = await api().post('/api/auth/login').send({ email: outsider.email, password: PASSWORD });
    await api()
      .get(`/api/boards/${env.boardId}/export.csv`)
      .set('Authorization', `Bearer ${login.body.accessToken as string}`)
      .expect(403);
  });

  it('keeps imported text that looks like a formula as text and stops at a full column', async () => {
    const env = await setup({ doneLimit: 3 });
    const lines = Array.from({ length: 10 }, (_, index) =>
      row(index * 2 + 1, false, index === 0 ? '=1+1' : `Done ${index}`),
    );
    const uploaded = (await upload(env.boardId, write('wip.csv', lines)).expect(201)).body as Imp;
    await start(uploaded.id, { mapping: MAPPING, updateExisting: false }).expect(200);
    const done = await waitFor(uploaded.id, finished);
    expect(done).toMatchObject({ status: 'COMPLETED', created: 3, failed: 7 });
    expect((await ctx.prisma.column.findUniqueOrThrow({ where: { id: env.done } })).cardCount).toBe(3);
    expect(await ctx.prisma.card.count({ where: { boardId: env.boardId, title: '=1+1' } })).toBe(1);
    const errors = (await api().get(`/api/imports/${uploaded.id}/errors`).set(as(owner)).expect(200)).body as {
      items: { reason: string }[];
    };
    expect(errors.items[0]?.reason).toContain('is full');
  });

  it('cancels and keeps what was imported, or cancels and rolls everything back', async () => {
    const env = await setup();
    const path = write(
      'cancel.csv',
      Array.from({ length: 12_000 }, (_, index) => row(index)),
    );
    for (const mode of ['keep', 'rollback'] as const) {
      const uploaded = (await upload(env.boardId, path).expect(201)).body as Imp;
      await start(uploaded.id, {
        mapping: { ...MAPPING, externalId: undefined },
        updateExisting: false,
        defaultColumnId: env.todo,
      }).expect(200);
      await waitFor(uploaded.id, (imp) => imp.processedRows > 0 || finished(imp));
      await api().post(`/api/imports/${uploaded.id}/cancel`).set(as(owner)).send({ mode }).expect(200);
      const done = await waitFor(uploaded.id, finished);
      const remaining = await ctx.prisma.card.count({ where: { importId: uploaded.id } });
      if (mode === 'keep') {
        expect(done.status).toBe('CANCELLED');
        expect(remaining).toBe(done.created);
        expect(remaining).toBeGreaterThan(0);
        expect(remaining).toBeLessThan(12_000);
      } else {
        expect(done.status).toBe('ROLLED_BACK');
        expect(remaining).toBe(0);
      }
    }
    const columns = await ctx.prisma.column.findMany({ where: { boardId: env.boardId } });
    const counted = columns.reduce((sum, column) => sum + column.cardCount, 0);
    expect(counted).toBe(await ctx.prisma.card.count({ where: { boardId: env.boardId } }));
  }, 300_000);

  it('rejects wrong files, a bad mapping and anyone but the owner', async () => {
    const env = await setup();
    const notCsv = join(directory, 'notes.pdf');
    writeFileSync(notCsv, 'not a csv');
    expect((await upload(env.boardId, notCsv).expect(422)).body.code).toBe('UNSUPPORTED_FILE');
    const empty = join(directory, 'empty.csv');
    writeFileSync(empty, '');
    expect((await upload(env.boardId, empty).expect(422)).body.code).toBe('EMPTY_FILE');

    const path = write('small.csv', [row(1)]);
    await upload(env.boardId, path, editor).expect(403);
    await upload(env.boardId, path, viewer).expect(403);
    const uploaded = (await upload(env.boardId, path).expect(201)).body as Imp;
    expect(
      (await start(uploaded.id, { mapping: { title: 'Nope' }, defaultColumnId: env.todo }).expect(422)).body.code,
    ).toBe('MAPPING_INVALID');
    expect((await start(uploaded.id, { mapping: { title: 'Title' } }).expect(422)).body.code).toBe('MAPPING_INVALID');
    expect(
      (await start(uploaded.id, { mapping: { title: 'Title', column: 'Status' }, updateExisting: true }).expect(422))
        .body.code,
    ).toBe('MAPPING_INVALID');
    await start(uploaded.id, { mapping: MAPPING }, editor).expect(403);
    await start(uploaded.id, { mapping: MAPPING }).expect(200);
    await waitFor(uploaded.id, finished);
    expect((await start(uploaded.id, { mapping: MAPPING }).expect(409)).body.code).toBe('IMPORT_ALREADY_STARTED');
    await api().get(`/api/imports/${uploaded.id}`).set(as(editor)).expect(403);
  });

  it('refuses a file with more than 100,000 rows', async () => {
    const env = await setup();
    const path = write(
      'huge.csv',
      Array.from({ length: 100_001 }, (_, index) => `K-${index},T${index},,Todo,,,,,`),
    );
    const uploaded = (await upload(env.boardId, path).expect(201)).body as Imp;
    expect((await start(uploaded.id, { mapping: MAPPING }).expect(422)).body.code).toBe('TOO_MANY_ROWS');
  }, 120_000);

  it('reads a semicolon file with a byte order mark and quoted multi-line cells', async () => {
    const env = await setup();
    const path = join(directory, 'semicolon.csv');
    writeFileSync(path, '﻿Key;Title;Description;Status\nK-1;"Line one";"first\nsecond";Todo\nK-2;Plain;;Todo\n');
    const uploaded = (await upload(env.boardId, path).expect(201)).body as Imp;
    expect(uploaded.headers).toEqual(['Key', 'Title', 'Description', 'Status']);
    await start(uploaded.id, {
      mapping: { title: 'Title', description: 'Description', column: 'Status', externalId: 'Key' },
    }).expect(200);
    const done = await waitFor(uploaded.id, finished);
    expect(done).toMatchObject({ status: 'COMPLETED', created: 2, failed: 0 });
    expect(
      (await ctx.prisma.card.findFirstOrThrow({ where: { boardId: env.boardId, externalId: 'K-1' } })).description,
    ).toBe('first\nsecond');
  });
});
