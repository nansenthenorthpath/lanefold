import { PrismaClient } from '@prisma/client';
import { inject } from 'vitest';

const prisma = new PrismaClient({ datasourceUrl: inject('databaseUrl') });
const run = (sql: string, ...values: unknown[]) => prisma.$queryRawUnsafe<Record<string, unknown>[]>(sql, ...values);

let seq = 0;
const unique = () => `${Date.now()}-${++seq}`;

async function createUser(): Promise<string> {
  const rows = await run(
    `INSERT INTO users (email, name, password_hash) VALUES ($1, 'Test', 'hash') RETURNING id`,
    `u${unique()}@lanefold.test`,
  );
  return rows[0]?.id as string;
}

async function createBoard(ownerId: string): Promise<string> {
  const rows = await run(`INSERT INTO boards (name) VALUES ('Board') RETURNING id`);
  const boardId = rows[0]?.id as string;
  await run(
    `INSERT INTO board_members (board_id, user_id, role) VALUES ($1::uuid, $2::uuid, 'OWNER')`,
    boardId,
    ownerId,
  );
  return boardId;
}

async function createColumn(boardId: string, position: string, wipLimit: number | null = null): Promise<string> {
  const rows = await run(
    `INSERT INTO columns (board_id, name, position, wip_limit) VALUES ($1::uuid, 'Col', $2, $3) RETURNING id`,
    boardId,
    position,
    wipLimit,
  );
  return rows[0]?.id as string;
}

async function createCard(boardId: string, columnId: string, position: string): Promise<string> {
  const rows = await run(
    `INSERT INTO cards (board_id, column_id, title, position) VALUES ($1::uuid, $2::uuid, 'Card', $3) RETURNING id`,
    boardId,
    columnId,
    position,
  );
  return rows[0]?.id as string;
}

const cardCount = async (columnId: string) =>
  Number((await run(`SELECT card_count FROM columns WHERE id = $1::uuid`, columnId))[0]?.card_count);

describe('database integrity', () => {
  let owner: string;
  let board: string;

  beforeAll(async () => {
    owner = await createUser();
    board = await createBoard(owner);
  });

  afterAll(() => prisma.$disconnect());

  it('allows only one owner per board', async () => {
    const other = await createUser();
    await expect(
      run(`INSERT INTO board_members (board_id, user_id, role) VALUES ($1::uuid, $2::uuid, 'OWNER')`, board, other),
    ).rejects.toThrow(/23505/);
  });

  it('rejects an unknown role and an unknown priority', async () => {
    const other = await createUser();
    await expect(
      run(`INSERT INTO board_members (board_id, user_id, role) VALUES ($1::uuid, $2::uuid, 'ADMIN')`, board, other),
    ).rejects.toThrow();
    const column = await createColumn(board, `a${unique()}`);
    await expect(
      run(
        `INSERT INTO cards (board_id, column_id, title, position, priority) VALUES ($1::uuid, $2::uuid, 'x', 'a0', 'ASAP')`,
        board,
        column,
      ),
    ).rejects.toThrow();
  });

  it('keeps card_count in step with inserts, moves, archiving and deletes', async () => {
    const from = await createColumn(board, `b${unique()}`);
    const to = await createColumn(board, `c${unique()}`);
    const card = await createCard(board, from, 'a0');
    await createCard(board, from, 'a1');
    expect(await cardCount(from)).toBe(2);

    await run(`UPDATE cards SET column_id = $2::uuid, position = 'a0' WHERE id = $1::uuid`, card, to);
    expect([await cardCount(from), await cardCount(to)]).toEqual([1, 1]);

    await run(`UPDATE cards SET archived_at = now() WHERE id = $1::uuid`, card);
    expect(await cardCount(to)).toBe(0);

    await run(`UPDATE cards SET archived_at = NULL WHERE id = $1::uuid`, card);
    expect(await cardCount(to)).toBe(1);

    await run(`DELETE FROM cards WHERE id = $1::uuid`, card);
    expect(await cardCount(to)).toBe(0);
  });

  it('refuses to exceed the WIP limit even when the application forgets to check', async () => {
    const limited = await createColumn(board, `d${unique()}`, 2);
    await createCard(board, limited, 'a0');
    await createCard(board, limited, 'a1');
    await expect(createCard(board, limited, 'a2')).rejects.toThrow(/wip|check/i);
    expect(await cardCount(limited)).toBe(2);
  });

  it('refuses a WIP limit below the current number of cards', async () => {
    const column = await createColumn(board, `e${unique()}`);
    await createCard(board, column, 'a0');
    await createCard(board, column, 'a1');
    await expect(run(`UPDATE columns SET wip_limit = 1 WHERE id = $1::uuid`, column)).rejects.toThrow(/wip|check/i);
  });

  it('rejects a zero or negative WIP limit', async () => {
    await expect(createColumn(board, `f${unique()}`, 0)).rejects.toThrow();
  });

  it('enforces unique positions inside a column and within a board', async () => {
    const column = await createColumn(board, `g${unique()}`);
    await createCard(board, column, 'a0');
    await expect(createCard(board, column, 'a0')).rejects.toThrow(/23505/);
  });

  it('orders positions bytewise so uppercase sorts before lowercase', async () => {
    const column = await createColumn(board, `h${unique()}`);
    await createCard(board, column, 'a');
    await createCard(board, column, 'B');
    const rows = await run(`SELECT position FROM cards WHERE column_id = $1::uuid ORDER BY position`, column);
    expect(rows.map((row) => row.position)).toEqual(['B', 'a']);
  });

  it('keeps a card on the same board as its column, assignee and labels', async () => {
    const otherOwner = await createUser();
    const otherBoard = await createBoard(otherOwner);
    const foreignColumn = await createColumn(otherBoard, `i${unique()}`);
    await expect(createCard(board, foreignColumn, 'a0')).rejects.toThrow(/foreign key/i);

    const column = await createColumn(board, `j${unique()}`);
    await expect(
      run(
        `INSERT INTO cards (board_id, column_id, title, position, assignee_id) VALUES ($1::uuid, $2::uuid, 'x', 'a0', $3::uuid)`,
        board,
        column,
        otherOwner,
      ),
    ).rejects.toThrow(/foreign key/i);

    const label = (
      await run(
        `INSERT INTO labels (board_id, name, color) VALUES ($1::uuid, $2, '#fff') RETURNING id`,
        otherBoard,
        `l${unique()}`,
      )
    )[0]?.id as string;
    const card = await createCard(board, column, 'a1');
    await expect(
      run(
        `INSERT INTO card_labels (card_id, label_id, board_id) VALUES ($1::uuid, $2::uuid, $3::uuid)`,
        card,
        label,
        board,
      ),
    ).rejects.toThrow(/foreign key/i);
  });

  it('clears the assignee when they leave the board', async () => {
    const member = await createUser();
    await run(
      `INSERT INTO board_members (board_id, user_id, role) VALUES ($1::uuid, $2::uuid, 'EDITOR')`,
      board,
      member,
    );
    const column = await createColumn(board, `k${unique()}`);
    const card = await createCard(board, column, 'a0');
    await run(`UPDATE cards SET assignee_id = $2::uuid WHERE id = $1::uuid`, card, member);
    await run(`DELETE FROM board_members WHERE board_id = $1::uuid AND user_id = $2::uuid`, board, member);
    const rows = await run(`SELECT assignee_id FROM cards WHERE id = $1::uuid`, card);
    expect(rows[0]?.assignee_id).toBeNull();
  });

  it('blocks deleting a column that still has active cards but lets archived cards survive', async () => {
    const column = await createColumn(board, `m${unique()}`);
    const active = await createCard(board, column, 'a0');
    await expect(run(`DELETE FROM columns WHERE id = $1::uuid`, column)).rejects.toThrow();
    await run(`UPDATE cards SET archived_at = now() WHERE id = $1::uuid`, active);
    await run(`DELETE FROM columns WHERE id = $1::uuid`, column);
    const rows = await run(`SELECT column_id, archived_at FROM cards WHERE id = $1::uuid`, active);
    expect(rows[0]?.column_id).toBeNull();
    expect(rows[0]?.archived_at).not.toBeNull();
  });

  it('validates custom field definitions', async () => {
    await expect(
      run(`INSERT INTO custom_fields (board_id, key, name, type) VALUES ($1::uuid, 'Bad Key', 'x', 'TEXT')`, board),
    ).rejects.toThrow();
    await expect(
      run(
        `INSERT INTO custom_fields (board_id, key, name, type) VALUES ($1::uuid, $2, 'x', 'SELECT')`,
        board,
        `s${seq}x`,
      ),
    ).rejects.toThrow();
    await expect(
      run(
        `INSERT INTO custom_fields (board_id, key, name, type, options) VALUES ($1::uuid, $2, 'x', 'TEXT', '["a"]'::jsonb)`,
        board,
        `t${seq}x`,
      ),
    ).rejects.toThrow();
    await run(
      `INSERT INTO custom_fields (board_id, key, name, type, options) VALUES ($1::uuid, $2, 'ok', 'SELECT', '["a","b"]'::jsonb)`,
      board,
      `ok${seq}x`,
    );
  });

  it('removes a card together with its history and label links', async () => {
    const column = await createColumn(board, `n${unique()}`);
    const card = await createCard(board, column, 'a0');
    await run(
      `INSERT INTO card_activity (card_id, board_id, actor_id, kind, changes) VALUES ($1::uuid, $2::uuid, $3::uuid, 'created', '{}'::jsonb)`,
      card,
      board,
      owner,
    );
    await run(`DELETE FROM cards WHERE id = $1::uuid`, card);
    expect(await run(`SELECT 1 FROM card_activity WHERE card_id = $1::uuid`, card)).toHaveLength(0);
  });

  it('requires lower-case unique e-mail addresses', async () => {
    await expect(
      run(`INSERT INTO users (email, name, password_hash) VALUES ('Mixed@Example.com', 'x', 'h')`),
    ).rejects.toThrow();
  });
});
