import { expect, test } from '@playwright/test';

const PASSWORD = 'Password123!';
const OWNER = 'olena.shevchenko@lanefold.test';
const VIEWER = 'sofia.moroz@lanefold.test';

async function login(request: import('@playwright/test').APIRequestContext, email: string) {
  const response = await request.post('/api/auth/login', { data: { email, password: PASSWORD } });
  expect(response.status()).toBe(200);
  const body = (await response.json()) as { accessToken: string };
  return { Authorization: `Bearer ${body.accessToken}` };
}

test.describe('API through the running server', () => {
  test('rejects anonymous requests and bad credentials with the unified error shape', async ({ request }) => {
    const anonymous = await request.get('/api/boards');
    expect(anonymous.status()).toBe(401);
    expect(await anonymous.json()).toMatchObject({ code: 'UNAUTHORIZED' });
    const wrong = await request.post('/api/auth/login', { data: { email: OWNER, password: 'wrong-password' } });
    expect(wrong.status()).toBe(401);
    expect(await wrong.json()).toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  test('serves the OpenAPI document', async ({ request }) => {
    const response = await request.get('/api/docs-json');
    expect(response.status()).toBe(200);
    const document = (await response.json()) as { paths: Record<string, unknown> };
    expect(Object.keys(document.paths)).toEqual(expect.arrayContaining(['/api/auth/login', '/api/cards/{id}/move']));
  });

  test('lists seeded boards for a member and loads a board with its columns', async ({ request }) => {
    const headers = await login(request, OWNER);
    const boards = (await (await request.get('/api/boards', { headers })).json()) as { id: string; name: string }[];
    expect(boards.length).toBeGreaterThanOrEqual(1);
    const detail = await request.get(`/api/boards/${boards.find((item) => item.name === 'Product roadmap')?.id}`, {
      headers,
    });
    expect(detail.status()).toBe(200);
    const body = (await detail.json()) as { columns: unknown[]; members: unknown[] };
    expect(body.columns.length).toBeGreaterThan(0);
    expect(body.members.length).toBeGreaterThan(0);
  });

  test('creates, edits, moves and deletes a card end to end', async ({ request }) => {
    const headers = await login(request, OWNER);
    const boards = (await (await request.get('/api/boards', { headers })).json()) as { id: string; name: string }[];
    const board = (await (
      await request.get(`/api/boards/${boards.find((item) => item.name === 'Product roadmap')?.id}`, { headers })
    ).json()) as {
      id: string;
      columns: { id: string; wipLimit: number | null; cardCount: number }[];
    };
    const [first, second] = board.columns.filter((column) => column.wipLimit === null);
    expect(first && second).toBeTruthy();

    const created = await request.post(`/api/boards/${board.id}/cards`, {
      headers,
      data: { title: 'Playwright card', columnId: first?.id },
    });
    expect(created.status()).toBe(201);
    const card = (await created.json()) as { id: string; version: number };

    const edited = await request.patch(`/api/cards/${card.id}`, {
      headers,
      data: { version: card.version, priority: 'HIGH' },
    });
    expect(edited.status()).toBe(200);
    const stale = await request.patch(`/api/cards/${card.id}`, {
      headers,
      data: { version: card.version, priority: 'LOW' },
    });
    expect(stale.status()).toBe(409);
    expect(await stale.json()).toMatchObject({ code: 'CARD_CONFLICT' });

    const moved = await request.post(`/api/cards/${card.id}/move`, { headers, data: { columnId: second?.id } });
    expect(moved.status()).toBe(200);
    expect(await moved.json()).toMatchObject({ columnId: second?.id, version: 2 });

    const activity = (await (await request.get(`/api/cards/${card.id}/activity`, { headers })).json()) as {
      items: { kind: string }[];
    };
    expect(activity.items.map((item) => item.kind)).toEqual(['moved', 'updated', 'created']);

    expect((await request.delete(`/api/cards/${card.id}`, { headers })).status()).toBe(204);
  });

  test('keeps viewers read-only', async ({ request }) => {
    const owner = await login(request, OWNER);
    const boards = (await (await request.get('/api/boards', { headers: owner })).json()) as {
      id: string;
      role: string;
    }[];
    const viewer = await login(request, VIEWER);
    const viewerBoards = (await (await request.get('/api/boards', { headers: viewer })).json()) as {
      id: string;
      role: string;
    }[];
    const readOnly = viewerBoards.find((board) => board.role === 'VIEWER' && boards.some((own) => own.id === board.id));
    expect(readOnly).toBeTruthy();
    const detail = (await (await request.get(`/api/boards/${readOnly?.id}`, { headers: viewer })).json()) as {
      columns: { id: string }[];
    };
    const attempt = await request.post(`/api/boards/${readOnly?.id}/cards`, {
      headers: viewer,
      data: { title: 'nope', columnId: detail.columns[0]?.id },
    });
    expect(attempt.status()).toBe(403);
  });
});
