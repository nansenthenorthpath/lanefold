import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { addCards, createFixture, openBoard, OWNER, signInAs, type Fixture } from './support/api';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!window.localStorage.getItem('lanefold.locale')) window.localStorage.setItem('lanefold.locale', 'en');
  });
});

async function many(request: APIRequestContext, fixture: Fixture, columnId: string, count: number, prefix: string) {
  for (let start = 0; start < count; start += 50) {
    await Promise.all(
      Array.from({ length: Math.min(50, count - start) }, (_, index) =>
        request.post(`/api/boards/${fixture.boardId}/cards`, {
          headers: fixture.headers,
          data: { title: `${prefix} ${start + index}`, columnId },
        }),
      ),
    );
  }
}

async function openList(page: Page, boardId: string, query = '') {
  await page.evaluate(
    ({ id, search }) => {
      window.history.pushState({}, '', `/boards/${id}?view=list${search}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    },
    { id: boardId, search: query },
  );
  await expect(page.locator('.results__total')).toBeVisible();
}

test('archives a card from the panel and restores it from the archived list', async ({ page, request }) => {
  const fixture = await createFixture(request, [{ name: 'Todo' }]);
  await addCards(request, fixture, fixture.columns[0]!.id, ['Keep', 'Shelve me']);
  try {
    await signInAs(page, OWNER);
    await openBoard(page, fixture.boardId);
    await page.locator('article', { hasText: 'Shelve me' }).click();
    const panel = page.getByRole('complementary', { name: 'Card details' });
    await panel.getByRole('button', { name: 'Archive card' }).click();
    await expect(panel.getByText('This card is archived')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('article', { hasText: 'Shelve me' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Todo' }).getByText('1', { exact: true })).toBeVisible();

    await openList(page, fixture.boardId, '&archived=true');
    await page.locator('.result', { hasText: 'Shelve me' }).click();
    await page
      .getByRole('complementary', { name: 'Card details' })
      .getByRole('button', { name: 'Restore card' })
      .click();
    await expect(
      page.getByRole('complementary', { name: 'Card details' }).getByRole('button', { name: 'Archive card' }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await openBoard(page, fixture.boardId);
    await expect(page.locator('article', { hasText: 'Shelve me' })).toBeVisible();
  } finally {
    await fixture.cleanup();
  }
});

test('changes the priority of selected cards and shows the report', async ({ page, request }) => {
  const fixture = await createFixture(request, [{ name: 'Todo' }]);
  await addCards(request, fixture, fixture.columns[0]!.id, ['First', 'Second', 'Third']);
  try {
    await signInAs(page, OWNER);
    await openBoard(page, fixture.boardId);
    await openList(page, fixture.boardId);
    await page.getByRole('checkbox', { name: 'Select First' }).click();
    await page.getByRole('checkbox', { name: 'Select Second' }).click();
    const bar = page.getByRole('region', { name: 'Bulk actions' });
    await expect(bar.getByText('2 cards selected')).toBeVisible();
    await bar.getByLabel('Priority').selectOption('URGENT');
    await bar.getByRole('button', { name: 'Apply' }).click();
    const report = page.getByRole('dialog', { name: 'Bulk action report' });
    await expect(report.getByText('2 changed, 0 not changed.')).toBeVisible();
    await page.screenshot({ path: `test-results/bulk-report-${test.info().project.name}.png` });
    await report.getByRole('button', { name: 'Close' }).click();
    await expect(page.locator('.result', { hasText: 'First' }).getByText('Urgent')).toBeVisible();
    await expect(page.locator('.result', { hasText: 'Third' }).getByText('Medium')).toBeVisible();
  } finally {
    await fixture.cleanup();
  }
});

test('lists the cards that could not be moved and why', async ({ page, request }) => {
  const fixture = await createFixture(request, [{ name: 'Todo' }, { name: 'Tiny', wipLimit: 2 }]);
  await addCards(request, fixture, fixture.columns[0]!.id, ['A', 'B', 'C', 'D']);
  try {
    await signInAs(page, OWNER);
    await openBoard(page, fixture.boardId);
    await openList(page, fixture.boardId);
    await page.getByLabel('Select the 4 cards shown').check();
    const bar = page.getByRole('region', { name: 'Bulk actions' });
    await bar.getByLabel('Action').selectOption('move');
    await bar.getByLabel('Column').selectOption({ label: 'Tiny' });
    await bar.getByRole('button', { name: 'Apply' }).click();
    const report = page.getByRole('dialog', { name: 'Bulk action report' });
    await expect(report.getByText('2 changed, 2 not changed.')).toBeVisible();
    await expect(report.getByText('The column is full')).toHaveCount(2);
  } finally {
    await fixture.cleanup();
  }
});

test('selects every card that matches the search, not just the loaded ones', async ({ page, request }) => {
  test.setTimeout(90_000);
  const fixture = await createFixture(request, [{ name: 'Todo' }]);
  await many(request, fixture, fixture.columns[0]!.id, 120, 'Batch');
  try {
    await signInAs(page, OWNER);
    await openBoard(page, fixture.boardId);
    await openList(page, fixture.boardId, '&q=Batch');
    await page.getByLabel(/Select the \d+ cards shown/).check();
    await page.getByRole('button', { name: 'Select all 120 cards that match' }).click();
    const bar = page.getByRole('region', { name: 'Bulk actions' });
    await expect(bar.getByText('120 cards selected')).toBeVisible();
    await bar.getByLabel('Action').selectOption('archive');
    await bar.getByRole('button', { name: 'Apply' }).click();
    await page.getByRole('dialog', { name: 'Apply to many cards?' }).getByRole('button', { name: 'Apply' }).click();
    await expect(
      page.getByRole('dialog', { name: 'Bulk action report' }).getByText('120 changed, 0 not changed.'),
    ).toBeVisible({ timeout: 30_000 });
    const left = (await (
      await request.get(`/api/boards/${fixture.boardId}/cards/search?limit=1`, { headers: fixture.headers })
    ).json()) as { total: number };
    expect(left.total).toBe(0);
  } finally {
    await fixture.cleanup();
  }
});

test('runs a large action in the background with progress and a notification', async ({ page, request, isMobile }) => {
  test.skip(isMobile, 'long background run is checked on desktop');
  test.setTimeout(150_000);
  const fixture = await createFixture(request, [{ name: 'Todo' }]);
  await many(request, fixture, fixture.columns[0]!.id, 560, 'Mass');
  try {
    await signInAs(page, OWNER);
    await openBoard(page, fixture.boardId);
    await openList(page, fixture.boardId);
    await page.getByLabel(/Select the \d+ cards shown/).check();
    await page.getByRole('button', { name: /Select all 560 cards that match/ }).click();
    const bar = page.getByRole('region', { name: 'Bulk actions' });
    await bar.getByLabel('Action').selectOption('priority');
    await bar.getByLabel('Priority').selectOption('LOW');
    await bar.getByRole('button', { name: 'Apply' }).click();
    await page.getByRole('dialog', { name: 'Apply to many cards?' }).getByRole('button', { name: 'Apply' }).click();

    const banner = page.locator('.bulkbanner');
    await expect(banner).toBeVisible();
    await expect(banner.getByText('560 changed, 0 not changed.')).toBeVisible({ timeout: 120_000 });
    await expect(page.getByRole('button', { name: /Open notifications/ })).toBeVisible();
    await page.getByRole('button', { name: /Open notifications/ }).click();
    await expect(
      page
        .getByRole('dialog', { name: 'Notifications' })
        .getByText('Bulk action finished: 560 changed, 0 not changed')
        .first(),
    ).toBeVisible();
    await banner.getByRole('button', { name: 'View report' }).click();
    await expect(page.getByRole('dialog', { name: 'Bulk action report' })).toBeVisible();
  } finally {
    await fixture.cleanup();
  }
});

test('does not offer selection to a viewer', async ({ page, request }) => {
  const fixture = await createFixture(request, [{ name: 'Todo' }], { viewer: true });
  await addCards(request, fixture, fixture.columns[0]!.id, ['Look only']);
  try {
    await signInAs(page, 'sofia.moroz@lanefold.test');
    await openBoard(page, fixture.boardId);
    await openList(page, fixture.boardId);
    await expect(page.locator('.result', { hasText: 'Look only' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: /Select/ })).toHaveCount(0);
  } finally {
    await fixture.cleanup();
  }
});
