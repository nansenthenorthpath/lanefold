import { INestApplication } from '@nestjs/common';
import { BoardRole } from '@prisma/client';
import request from 'supertest';
import { createBoard, createUser, PASSWORD } from './support/factories';
import { createTestApp, TestApp } from './support/app';

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Outcome {
  status: number;
  code?: string;
}

describe('randomized parallel stress on a real database', () => {
  let ctx: TestApp;
  let http: INestApplication;
  const people: { id: string; email: string }[] = [];
  const headers: Record<string, { Authorization: string }> = {};
  const api = () => request(http.getHttpServer());
  const as = (index: number) => headers[people[index % people.length]!.id] as { Authorization: string };

  beforeAll(async () => {
    ctx = await createTestApp();
    http = ctx.app;
    for (let index = 0; index < 4; index += 1) {
      const user = await createUser(ctx.prisma);
      people.push(user);
      const response = await api().post('/api/auth/login').send({ email: user.email, password: PASSWORD });
      headers[user.id] = { Authorization: `Bearer ${response.body.accessToken}` };
    }
  });
  afterAll(() => ctx.close());

  async function newBoard(limits: (number | null)[]) {
    const board = await createBoard(
      ctx.prisma,
      people.map((user, index) => ({ userId: user.id, role: index === 0 ? BoardRole.OWNER : BoardRole.EDITOR })),
    );
    const columns = [];
    for (const [index, wipLimit] of limits.entries()) {
      columns.push(
        await ctx.prisma.column.create({
          data: { boardId: board.id, name: `Col ${index}`, position: String.fromCharCode(66 + index * 5), wipLimit },
        }),
      );
    }
    return { boardId: board.id, columns };
  }

  async function seedCards(boardId: string, columnId: string, count: number): Promise<string[]> {
    const ids: string[] = [];
    for (let index = 0; index < count; index += 1) {
      const response = await api()
        .post(`/api/boards/${boardId}/cards`)
        .set(as(0))
        .send({ title: `seed ${index}`, columnId })
        .expect(201);
      ids.push(response.body.id as string);
    }
    return ids;
  }

  async function outcome(pending: request.Test): Promise<Outcome> {
    const response = await pending;
    return { status: response.status, code: (response.body as { code?: string } | undefined)?.code };
  }

  async function assertIntegrity(boardId: string) {
    const columns = await ctx.prisma.column.findMany({ where: { boardId } });
    for (const column of columns) {
      const cards = await ctx.prisma.card.findMany({
        where: { columnId: column.id, archivedAt: null },
        orderBy: { position: 'asc' },
        select: { position: true },
      });
      expect(column.cardCount, `card_count of ${column.name}`).toBe(cards.length);
      if (column.wipLimit !== null) expect(cards.length).toBeLessThanOrEqual(column.wipLimit);
      const keys = cards.map((card) => card.position);
      expect(new Set(keys).size).toBe(keys.length);
      const bytewise = [...keys].sort((a, b) => Buffer.from(a).compare(Buffer.from(b)));
      expect(keys).toEqual(bytewise);
    }
    const orphans = await ctx.prisma.card.count({ where: { boardId, columnId: null, archivedAt: null } });
    expect(orphans).toBe(0);
  }

  const acceptable = new Set([200, 201, 204, 409, 422]);
  const expectNoServerErrors = (outcomes: Outcome[]) => {
    const bad = outcomes.filter((item) => !acceptable.has(item.status));
    expect(bad).toEqual([]);
  };

  it.each([1, 2, 3])('never exceeds a WIP limit under random concurrent creates and moves (seed %i)', async (seed) => {
    const random = seededRandom(seed);
    const limit = 5;
    const { boardId, columns } = await newBoard([limit, null, null]);
    const [limited, plain, other] = [columns[0]!.id, columns[1]!.id, columns[2]!.id];
    const pool = [...(await seedCards(boardId, plain, 24)), ...(await seedCards(boardId, other, 12))];
    const seeded = await seedCards(boardId, limited, 3);
    const movable = [...pool, ...seeded];

    const operations: Promise<Outcome>[] = [];
    for (let index = 0; index < 90; index += 1) {
      const roll = random();
      const person = Math.floor(random() * people.length);
      if (roll < 0.3) {
        const columnId = [limited, limited, plain, other][Math.floor(random() * 4)]!;
        operations.push(
          outcome(
            api()
              .post(`/api/boards/${boardId}/cards`)
              .set(as(person))
              .send({ title: `new ${index}`, columnId }),
          ),
        );
      } else {
        const cardId = movable[Math.floor(random() * movable.length)]!;
        const columnId = [limited, limited, limited, plain, other][Math.floor(random() * 5)]!;
        const body: Record<string, unknown> = { columnId };
        if (random() < 0.3) body.afterId = null;
        operations.push(outcome(api().post(`/api/cards/${cardId}/move`).set(as(person)).send(body)));
      }
    }
    const results = await Promise.all(operations);
    expectNoServerErrors(results);
    for (const result of results.filter((item) => item.status === 409)) expect(result.code).toBe('WIP_LIMIT_REACHED');
    expect(results.some((item) => item.code === 'WIP_LIMIT_REACHED')).toBe(true);
    await assertIntegrity(boardId);
    const limitedRow = await ctx.prisma.column.findUniqueOrThrow({ where: { id: limited } });
    expect(limitedRow.cardCount).toBeLessThanOrEqual(limit);
  });

  it('lets exactly the free slots through when many people move into one column at once', async () => {
    const { boardId, columns } = await newBoard([5, null]);
    await seedCards(boardId, columns[0]!.id, 2);
    const waiting = await seedCards(boardId, columns[1]!.id, 30);
    const results = await Promise.all(
      waiting.map((id, index) =>
        outcome(api().post(`/api/cards/${id}/move`).set(as(index)).send({ columnId: columns[0]!.id })),
      ),
    );
    expect(results.filter((item) => item.status === 200)).toHaveLength(3);
    expect(results.filter((item) => item.status === 409)).toHaveLength(27);
    await assertIntegrity(boardId);
  });

  it('survives creates, moves, deletes, archives-by-delete and limit changes racing each other', async () => {
    const random = seededRandom(77);
    const { boardId, columns } = await newBoard([6, 6, null]);
    const ids = [
      ...(await seedCards(boardId, columns[0]!.id, 4)),
      ...(await seedCards(boardId, columns[1]!.id, 4)),
      ...(await seedCards(boardId, columns[2]!.id, 20)),
    ];
    const operations: Promise<Outcome>[] = [];
    for (let index = 0; index < 120; index += 1) {
      const roll = random();
      const person = Math.floor(random() * people.length);
      const column = columns[Math.floor(random() * columns.length)]!;
      const cardId = ids[Math.floor(random() * ids.length)]!;
      if (roll < 0.25) {
        operations.push(
          outcome(
            api()
              .post(`/api/boards/${boardId}/cards`)
              .set(as(person))
              .send({ title: `n${index}`, columnId: column.id }),
          ),
        );
      } else if (roll < 0.8) {
        const anchor = ids[Math.floor(random() * ids.length)]!;
        const afterId = random() < 0.4 && anchor !== cardId ? anchor : undefined;
        operations.push(
          outcome(api().post(`/api/cards/${cardId}/move`).set(as(person)).send({ columnId: column.id, afterId })),
        );
      } else if (roll < 0.9) {
        operations.push(outcome(api().delete(`/api/cards/${cardId}`).set(as(person))));
      } else {
        operations.push(
          outcome(
            api()
              .patch(`/api/columns/${column.id}`)
              .set(as(person))
              .send({ wipLimit: 5 + Math.floor(random() * 4) }),
          ),
        );
      }
    }
    const results = await Promise.all(operations);
    const unexpected = results.filter((item) => ![200, 201, 204, 404, 409, 422].includes(item.status));
    expect(unexpected).toEqual([]);
    await assertIntegrity(boardId);
  });

  it('gives each of many parallel creates in one column a unique, sorted position', async () => {
    const { boardId, columns } = await newBoard([null]);
    const results = await Promise.all(
      Array.from({ length: 40 }, (_, index) =>
        outcome(
          api()
            .post(`/api/boards/${boardId}/cards`)
            .set(as(index))
            .send({ title: `c${index}`, columnId: columns[0]!.id }),
        ),
      ),
    );
    expect(results.every((item) => item.status === 201)).toBe(true);
    await assertIntegrity(boardId);
    expect(await ctx.prisma.card.count({ where: { boardId } })).toBe(40);
  });

  it('keeps positions unique and sorted when cards are reordered by many people into the same gaps', async () => {
    const random = seededRandom(5);
    const { boardId, columns } = await newBoard([null, null]);
    const ids = await seedCards(boardId, columns[0]!.id, 25);
    const operations: Promise<Outcome>[] = [];
    for (let index = 0; index < 100; index += 1) {
      const cardId = ids[Math.floor(random() * ids.length)]!;
      const anchor = ids[Math.floor(random() * 3)]!;
      const columnId = columns[Math.floor(random() * 2)]!.id;
      const body: Record<string, unknown> = { columnId };
      if (columnId === columns[0]!.id && anchor !== cardId && random() < 0.8) body.afterId = anchor;
      operations.push(outcome(api().post(`/api/cards/${cardId}/move`).set(as(index)).send(body)));
    }
    const results = await Promise.all(operations);
    const unexpected = results.filter((item) => item.status !== 200 && item.status !== 422);
    expect(unexpected).toEqual([]);
    await assertIntegrity(boardId);
    expect(await ctx.prisma.card.count({ where: { boardId, archivedAt: null } })).toBe(25);
  });

  it('crowds one gap with parallel moves, forcing the respread path, without breaking order', async () => {
    const { boardId, columns } = await newBoard([null, null]);
    const [anchor, tail] = await seedCards(boardId, columns[0]!.id, 2);
    const movers = await seedCards(boardId, columns[1]!.id, 60);
    for (let wave = 0; wave < 3; wave += 1) {
      const results = await Promise.all(
        movers.map((id, index) =>
          outcome(
            api().post(`/api/cards/${id}/move`).set(as(index)).send({ columnId: columns[0]!.id, afterId: anchor }),
          ),
        ),
      );
      expect(results.every((item) => item.status === 200)).toBe(true);
    }
    await assertIntegrity(boardId);
    const ordered = await ctx.prisma.card.findMany({
      where: { columnId: columns[0]!.id },
      orderBy: { position: 'asc' },
      select: { id: true },
    });
    expect(ordered[0]!.id).toBe(anchor);
    expect(ordered.at(-1)!.id).toBe(tail);
    expect(ordered).toHaveLength(62);
  });

  it('accepts exactly one of many parallel edits made on the same version, round after round', async () => {
    const { boardId, columns } = await newBoard([null]);
    const [cardId] = await seedCards(boardId, columns[0]!.id, 1);
    let version = 1;
    for (let round = 0; round < 8; round += 1) {
      const results = await Promise.all(
        Array.from({ length: 10 }, (_, index) =>
          api()
            .patch(`/api/cards/${cardId}`)
            .set(as(index))
            .send({ version, title: `round ${round} writer ${index}` })
            .then((response) => ({ status: response.status, body: response.body as Record<string, unknown> })),
        ),
      );
      const winners = results.filter((item) => item.status === 200);
      const losers = results.filter((item) => item.status === 409);
      expect(winners).toHaveLength(1);
      expect(losers).toHaveLength(9);
      for (const loser of losers) {
        expect(loser.body.code).toBe('CARD_CONFLICT');
        const current = (loser.body.details as { current: { version: number; title: string } }).current;
        expect(current.version).toBe(version + 1);
        expect(current.title).toBe(winners[0]!.body.title);
      }
      version += 1;
      const row = await ctx.prisma.card.findUniqueOrThrow({ where: { id: cardId } });
      expect(row.version).toBe(version);
      expect(row.title).toBe(winners[0]!.body.title);
    }
    const history = await ctx.prisma.cardActivity.count({ where: { cardId, kind: 'updated' } });
    expect(history).toBe(8);
  });

  it('keeps one winner per card when several cards are edited in parallel from random versions', async () => {
    const random = seededRandom(9);
    const { boardId, columns } = await newBoard([null]);
    const ids = await seedCards(boardId, columns[0]!.id, 6);
    for (let round = 0; round < 4; round += 1) {
      const versions = new Map<string, number>();
      for (const id of ids) versions.set(id, (await ctx.prisma.card.findUniqueOrThrow({ where: { id } })).version);
      const attempts = Array.from({ length: 36 }, (_, index) => {
        const id = ids[Math.floor(random() * ids.length)]!;
        return {
          id,
          run: api()
            .patch(`/api/cards/${id}`)
            .set(as(index))
            .send({
              version: versions.get(id),
              priority: ['LOW', 'HIGH', 'URGENT'][index % 3],
              title: `r${round}-${index}`,
            }),
        };
      });
      const settled = await Promise.all(
        attempts.map(async (attempt) => ({ id: attempt.id, status: (await attempt.run).status })),
      );
      expect(settled.every((item) => item.status === 200 || item.status === 409)).toBe(true);
      for (const id of ids) {
        const wins = settled.filter((item) => item.id === id && item.status === 200).length;
        const row = await ctx.prisma.card.findUniqueOrThrow({ where: { id } });
        expect(row.version - versions.get(id)!).toBe(wins);
      }
    }
  });

  it('creates columns in parallel without errors or duplicate positions', async () => {
    const { boardId } = await newBoard([]);
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        outcome(
          api()
            .post(`/api/boards/${boardId}/columns`)
            .set(as(index))
            .send({ name: `Parallel ${index}` }),
        ),
      ),
    );
    expect(results.filter((item) => item.status !== 201)).toEqual([]);
    const columns = await ctx.prisma.column.findMany({ where: { boardId }, orderBy: { position: 'asc' } });
    expect(columns).toHaveLength(12);
    expect(new Set(columns.map((column) => column.position)).size).toBe(12);
  });

  it('lowers a WIP limit against concurrent moves without a server error and never below the count', async () => {
    const { boardId, columns } = await newBoard([null, null]);
    await seedCards(boardId, columns[0]!.id, 2);
    const waiting = await seedCards(boardId, columns[1]!.id, 12);
    const operations: Promise<Outcome>[] = waiting.map((id, index) =>
      outcome(api().post(`/api/cards/${id}/move`).set(as(index)).send({ columnId: columns[0]!.id })),
    );
    operations.push(outcome(api().patch(`/api/columns/${columns[0]!.id}`).set(as(0)).send({ wipLimit: 6 })));
    const results = await Promise.all(operations);
    expect(results.filter((item) => item.status >= 500)).toEqual([]);
    await assertIntegrity(boardId);
  });
});
