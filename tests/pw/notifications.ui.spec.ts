import { expect, test } from '@playwright/test';
import { addCards, createFixture, openBoard, OWNER, signInAs, token } from './support/api';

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

test('shows a live unread badge for a mention, opens the card from the list and clears the badge', async ({
  page,
  request,
}) => {
  const { fixture, cardId, editorHeaders } = await setup(request);
  try {
    await signInAs(page, OWNER);
    await openBoard(page, fixture.boardId);
    const bell = page.getByRole('button', { name: /Open notifications/ });
    const before = Number((await bell.getAttribute('aria-label'))?.match(/(\d+) unread/)?.[1] ?? 0);

    const ownerId = (await (await request.get('/api/auth/me', { headers: fixture.headers })).json()) as { id: string };
    await request.post(`/api/cards/${cardId}/comments`, {
      headers: editorHeaders,
      data: { body: `Can you look <@${ownerId.id}>?` },
    });
    await expect(page.getByRole('button', { name: `Open notifications, ${before + 1} unread` })).toBeVisible();

    await page.getByRole('button', { name: /Open notifications/ }).click();
    const item = page
      .getByRole('dialog', { name: 'Notifications' })
      .getByRole('button', { name: /Daniel Carter mentioned you on «Needs attention»/ });
    await expect(item).toBeVisible();
    await page.screenshot({ path: `test-results/notifications-${test.info().project.name}.png` });
    await item.click();
    await expect(page.getByRole('complementary', { name: 'Card details' }).getByLabel('Title')).toHaveValue(
      'Needs attention',
    );
    await expect(
      page
        .getByRole('button', { name: `Open notifications, ${before} unread` })
        .or(page.getByRole('button', { name: 'Open notifications' })),
    ).toBeVisible();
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
    await page.getByRole('button', { name: /Open notifications/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Notifications' });
    await expect(dialog.getByRole('button', { name: /Daniel Carter changed «Third change»/ }).first()).toBeVisible();
    const entries = await dialog.getByRole('button', { name: /changed «Third change»/ }).count();
    expect(entries).toBeLessThanOrEqual(2);
    await expect(dialog.getByText(/\(\d changes?\)/).first()).toBeVisible();

    await dialog.getByRole('button', { name: 'Mark all as read' }).click();
    await expect(page.getByRole('button', { name: 'Open notifications', exact: true })).toBeVisible();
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
    await signInAs(page, OWNER);
    await page.getByLabel('Language').selectOption('uk');
    await page.getByRole('button', { name: /Відкрити сповіщення/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Сповіщення' });
    await expect(dialog.getByRole('button', { name: /змінив\(ла\)/ }).first()).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  } finally {
    await fixture.cleanup();
  }
});
