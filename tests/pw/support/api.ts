import type { APIRequestContext, Page } from '@playwright/test';

export const PASSWORD = 'Password123!';
export const OWNER = 'olivia.bennett@lanefold.test';
export const VIEWER = 'sophia.morgan@lanefold.test';

export async function token(request: APIRequestContext, email: string): Promise<string> {
  const response = await request.post('/api/auth/login', { data: { email, password: PASSWORD } });
  return ((await response.json()) as { accessToken: string }).accessToken;
}

export interface Fixture {
  boardId: string;
  columns: { id: string; name: string }[];
  headers: { Authorization: string };
  cleanup: () => Promise<void>;
}

export async function createFixture(
  request: APIRequestContext,
  columns: { name: string; wipLimit?: number; isDone?: boolean }[],
  options: { viewer?: boolean } = {},
): Promise<Fixture> {
  const headers = { Authorization: `Bearer ${await token(request, OWNER)}` };
  const board = (await (await request.post('/api/boards', { headers, data: { name: `PW ${Date.now()}` } })).json()) as {
    id: string;
  };
  const detail = (await (await request.get(`/api/boards/${board.id}`, { headers })).json()) as {
    columns: { id: string }[];
  };
  for (const column of detail.columns) await request.delete(`/api/columns/${column.id}`, { headers });
  const created: { id: string; name: string }[] = [];
  for (const column of columns) {
    const response = await request.post(`/api/boards/${board.id}/columns`, { headers, data: column });
    created.push((await response.json()) as { id: string; name: string });
  }
  if (options.viewer) {
    await request.post(`/api/boards/${board.id}/members`, { headers, data: { email: VIEWER, role: 'VIEWER' } });
  }
  return {
    boardId: board.id,
    columns: created,
    headers,
    cleanup: async () => {
      await request.delete(`/api/boards/${board.id}`, { headers });
    },
  };
}

export async function addCards(
  request: APIRequestContext,
  fixture: Fixture,
  columnId: string,
  titles: string[],
): Promise<string[]> {
  const ids: string[] = [];
  for (const title of titles) {
    const response = await request.post(`/api/boards/${fixture.boardId}/cards`, {
      headers: fixture.headers,
      data: { title, columnId },
    });
    ids.push(((await response.json()) as { id: string }).id);
  }
  return ids;
}

export async function signInAs(page: Page, email: string): Promise<void> {
  await page.goto('/login');
  await page.locator('input[type=email]').fill(email);
  await page.locator('input[type=password]').fill(PASSWORD);
  await page.locator('form button[type=submit]').click();
  await page.getByRole('navigation', { name: /Main navigation|Головна навігація/ }).waitFor();
}

export async function openBoard(page: Page, boardId: string): Promise<void> {
  await page.evaluate((id) => {
    window.history.pushState({}, '', `/boards/${id}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, boardId);
}

export async function dragTo(
  page: Page,
  from: import('@playwright/test').Locator,
  to: { x: number; y: number },
): Promise<void> {
  const box = await from.boundingBox();
  if (!box) throw new Error('Nothing to drag');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(80);
  await page.mouse.move(box.x + box.width / 2 + 12, box.y + box.height / 2 + 12, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.waitForTimeout(120);
  await page.mouse.up();
}

export const mainNav = (page: Page) => page.getByRole('navigation', { name: /Main navigation|Головна навігація/ });

export async function openInbox(page: Page): Promise<void> {
  await mainNav(page)
    .getByRole('link', { name: /Inbox|Вхідні/ })
    .click();
  await page.getByRole('heading', { level: 1, name: /Inbox|Вхідні/ }).waitFor();
}

export async function unreadCount(page: Page): Promise<number> {
  const badge = mainNav(page)
    .getByRole('link', { name: /Inbox|Вхідні/ })
    .locator('.nav-badge');
  if ((await badge.count()) === 0) return 0;
  return Number(((await badge.textContent()) ?? '').match(/\d+/)?.[0] ?? 0);
}

export async function openAutomations(page: Page): Promise<void> {
  const link = page.getByRole('link', { name: 'Automations' });
  if (await link.count()) {
    await link.first().click();
    return;
  }
  await page.getByRole('button', { name: 'More board actions' }).click();
  await page.getByRole('menuitem', { name: 'Automations' }).click();
}
