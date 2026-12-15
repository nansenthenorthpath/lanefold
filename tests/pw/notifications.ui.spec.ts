import { expect, test } from '@playwright/test';
import { addCards, createFixture, openBoard, openInbox, OWNER, signInAs, token, unreadCount } from './support/api';

const EDITOR = 'daniel.carter@lanefold.test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!window.localStorage.getItem('lanefold.locale')) window.localStorage.setItem('lanefold.locale', 'en');
  });
});

async function setup(request: import('@playwright/test').APIRequestContext) {
  const fixture = await createFixture(request, [{ name: 'Todo' }]);
  await request.post(`/api/boards/${fixture.boardId}/members`, {
    headers: fixture.headers,
    data: { email: EDITOR, role: 'EDITOR' },
  });
  const [cardId] = await addCards(request, fixture, fixture.columns[0]!.id, ['Needs attention']);
  const editorHeaders = { Authorization: `Bearer ${await token(request, EDITOR)}`, 'X-Client-Id': 'daniel-tab' };
  return { fixture, cardId: cardId!, editorHeaders };
}

test('shows a live unread badge for a mention, opens the card from the inbox and clears the badge', async ({
  page,
  request,
}) => {
  const { fixture, cardId, editorHeaders } = await setup(request);
  try {
    await signInAs(page, OWNER);
    await openBoard(page, fixture.boardId);
    const before = await unreadCount(page);

    const me = (await (await request.get('/api/auth/me', { headers: fixture.headers })).json()) as { id: string };
    await request.post(`/api/cards/${cardId}/comments`, {
      headers: editorHeaders,
      data: { body: `Can you look <@${me.id}>?` },
    });
    await expect.poll(() => unreadCount(page)).toBe(before + 1);

    await openInbox(page);
    const item = page.getByRole('button', { name: /Daniel Carter mentioned you on «Needs attention»/ });
    await expect(item).toBeVisible();
    await page.screenshot({ path: `test-results/inbox-${test.info().project.name}.png` });
    await item.click();
    await expect(page.getByRole('complementary', { name: 'Card details' }).getByLabel('Title')).toHaveValue(
      'Needs attention',
    );
    await expect.poll(() => unreadCount(page)).toBe(before);
  } finally {
    await fixture.cleanup();
  }
});

test('folds quick changes of a card assigned to me into one entry and marks everything read', async ({
  page,
  request,
}) => {
  const { fixture, cardId, editorHeaders } = await setup(request);
  const me = (await (await request.get('/api/auth/me', { headers: fixture.headers })).json()) as { id: string };
  await request.patch(`/api/cards/${cardId}`, { headers: fixture.headers, data: { version: 1, assigneeId: me.id } });
  try {
    await signInAs(page, OWNER);
    await openBoard(page, fixture.boardId);
    let version = 2;
    for (const title of ['First change', 'Second change', 'Third change']) {
      await request.patch(`/api/cards/${cardId}`, { headers: editorHeaders, data: { version, title } });
      version += 1;
    }
    await openInbox(page);
    await expect(page.getByRole('button', { name: /Daniel Carter changed «Third change»/ }).first()).toBeVisible();
    const entries = await page.getByRole('button', { name: /changed «Third change»/ }).count();
    expect(entries).toBeLessThanOrEqual(2);
    await expect(page.getByText(/\(\d changes?\)/).first()).toBeVisible();

    await page.getByRole('button', { name: 'Mark all as read' }).click();
    await expect.poll(() => unreadCount(page)).toBe(0);
  } finally {
    await fixture.cleanup();
  }
});

test('fits the phone screen and shows Ukrainian text', async ({ page, request, isMobile }) => {
  test.skip(!isMobile, 'phone layout only');
  const { fixture, cardId, editorHeaders } = await setup(request);
  const me = (await (await request.get('/api/auth/me', { headers: fixture.headers })).json()) as { id: string };
  await request.patch(`/api/cards/${cardId}`, { headers: fixture.headers, data: { version: 1, assigneeId: me.id } });
  await request.patch(`/api/cards/${cardId}`, { headers: editorHeaders, data: { version: 2, priority: 'URGENT' } });
  try {
    await page.addInitScript(() => window.localStorage.setItem('lanefold.locale', 'uk'));
    await page.goto('/login');
    await page.getByLabel('Електронна пошта').or(page.getByLabel('E-mail')).fill(OWNER);
    await page.getByLabel('Пароль').fill('Password123!');
    await page.getByRole('button', { name: 'Увійти' }).click();
    await page
      .getByRole('navigation', { name: 'Головна навігація' })
      .getByRole('link', { name: /Вхідні/ })
      .click();
    await expect(page.getByRole('button', { name: /змінив\(ла\)/ }).first()).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  } finally {
    await fixture.cleanup();
  }
});
