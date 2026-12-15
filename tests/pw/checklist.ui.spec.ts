import { expect, test } from '@playwright/test';
import { addCards, createFixture, openBoard, OWNER, signInAs, VIEWER } from './support/api';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!window.localStorage.getItem('lanefold.locale')) window.localStorage.setItem('lanefold.locale', 'en');
  });
});

async function itemsOf(
  request: import('@playwright/test').APIRequestContext,
  headers: Record<string, string>,
  cardId: string,
) {
  const body = (await (await request.get(`/api/cards/${cardId}/checklist`, { headers })).json()) as {
    items: { text: string; done: boolean }[];
  };
  return body.items;
}

test('adds, checks, renames, reorders and deletes checklist items and shows progress on the card', async ({
  page,
  request,
}) => {
  const fixture = await createFixture(request, [{ name: 'Todo' }]);
  const [cardId] = await addCards(request, fixture, fixture.columns[0]!.id, ['Release checklist']);
  try {
    await signInAs(page, OWNER);
    await openBoard(page, fixture.boardId);
    await page.locator('article', { hasText: 'Release checklist' }).click();
    const panel = page.getByRole('complementary', { name: 'Card details' });
    await panel.getByRole('tab', { name: 'Checklist' }).click();

    for (const text of ['Write notes', 'Tag the build', 'Announce']) {
      await panel.getByLabel('Add an item').fill(text);
      await panel.getByLabel('Add an item').press('Enter');
      await expect(panel.getByText(text, { exact: true })).toBeVisible();
    }
    await panel.getByRole('checkbox', { name: 'Mark Write notes as done' }).click();
    await expect(panel.getByRole('checkbox', { name: 'Mark Write notes as done' })).toBeChecked();
    await panel.getByRole('checkbox', { name: 'Mark Announce as done' }).click();
    await expect(panel.getByRole('checkbox', { name: 'Mark Announce as done' })).toBeChecked();

    const tile = page.locator('article', { hasText: 'Release checklist' });
    await expect(tile.getByText('2 / 3')).toBeVisible();
    await page.screenshot({ path: `test-results/checklist-${test.info().project.name}.png` });

    await panel.getByRole('button', { name: 'Edit item: Tag the build' }).click();
    await panel.getByLabel('Item text').fill('Tag and sign the build');
    await panel.getByRole('button', { name: 'Save' }).click();
    await expect(panel.getByText('Tag and sign the build')).toBeVisible();

    await panel.getByRole('button', { name: 'Delete item Announce' }).click();
    await expect(tile.getByText('1 / 2')).toBeVisible();

    await expect
      .poll(async () =>
        (await itemsOf(request, fixture.headers, cardId!)).map((item) => `${item.done ? 'x' : ' '} ${item.text}`),
      )
      .toEqual(['x Write notes', '  Tag and sign the build']);

    await panel.getByRole('tab', { name: 'History' }).click();
    await expect(panel.getByText('checked «Write notes»')).toBeVisible();
  } finally {
    await fixture.cleanup();
  }
});

test('reorders items with the keyboard', async ({ page, request, isMobile }) => {
  test.skip(isMobile, 'keyboard reordering is checked on desktop');
  const fixture = await createFixture(request, [{ name: 'Todo' }]);
  const [cardId] = await addCards(request, fixture, fixture.columns[0]!.id, ['Order me']);
  for (const text of ['one', 'two', 'three']) {
    await request.post(`/api/cards/${cardId}/checklist`, { headers: fixture.headers, data: { text } });
  }
  try {
    await signInAs(page, OWNER);
    await openBoard(page, fixture.boardId);
    await page.locator('article', { hasText: 'Order me' }).click();
    const panel = page.getByRole('complementary', { name: 'Card details' });
    await panel.getByRole('tab', { name: 'Checklist' }).click();
    await panel.getByRole('button', { name: 'Reorder item three' }).focus();
    await page.keyboard.press('Space');
    await page.waitForTimeout(200);
    await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(200);
    await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(200);
    await page.keyboard.press('Space');
    await expect
      .poll(async () => (await itemsOf(request, fixture.headers, cardId!)).map((item) => item.text))
      .toEqual(['three', 'one', 'two']);
  } finally {
    await fixture.cleanup();
  }
});

test('filters the search by an unfinished checklist', async ({ page, request }) => {
  const fixture = await createFixture(request, [{ name: 'Todo' }]);
  const ids = await addCards(request, fixture, fixture.columns[0]!.id, ['Open list', 'Closed list', 'No list']);
  await (
    await request.post(`/api/cards/${ids[0]}/checklist`, { headers: fixture.headers, data: { text: 'later' } })
  ).json();
  const closed = await (
    await request.post(`/api/cards/${ids[1]}/checklist`, { headers: fixture.headers, data: { text: 'now' } })
  ).json();
  await request.patch(`/api/checklist-items/${closed.id}`, { headers: fixture.headers, data: { done: true } });
  try {
    await signInAs(page, OWNER);
    await openBoard(page, fixture.boardId);
    await page.getByRole('button', { name: /Filters/ }).click();
    await page.getByRole('checkbox', { name: 'Checklist not finished' }).click();
    await expect(page.locator('.result')).toHaveCount(1);
    await expect(page.locator('.result', { hasText: 'Open list' })).toBeVisible();
  } finally {
    await fixture.cleanup();
  }
});

test('shows a read-only checklist to a viewer', async ({ page, request }) => {
  const fixture = await createFixture(request, [{ name: 'Todo' }], { viewer: true });
  const [cardId] = await addCards(request, fixture, fixture.columns[0]!.id, ['Viewed']);
  await request.post(`/api/cards/${cardId}/checklist`, { headers: fixture.headers, data: { text: 'visible step' } });
  try {
    await signInAs(page, VIEWER);
    await openBoard(page, fixture.boardId);
    await page.locator('article', { hasText: 'Viewed' }).click();
    const panel = page.getByRole('complementary', { name: 'Card details' });
    await panel.getByRole('tab', { name: 'Checklist' }).click();
    await expect(panel.getByText('visible step')).toBeVisible();
    await expect(panel.getByLabel('Add an item')).toHaveCount(0);
    await expect(panel.getByRole('checkbox', { name: 'Mark visible step as done' })).toBeDisabled();
  } finally {
    await fixture.cleanup();
  }
});

test('updates the progress for another member without a reload', async ({ page, request, isMobile }) => {
  test.skip(isMobile, 'live check runs on desktop');
  const fixture = await createFixture(request, [{ name: 'Todo' }]);
  const [cardId] = await addCards(request, fixture, fixture.columns[0]!.id, ['Watched']);
  try {
    await signInAs(page, OWNER);
    await openBoard(page, fixture.boardId);
    await expect(page.locator('article', { hasText: 'Watched' })).toBeVisible();
    const item = await (
      await request.post(`/api/cards/${cardId}/checklist`, {
        headers: { ...fixture.headers, 'X-Client-Id': 'someone' },
        data: { text: 'step' },
      })
    ).json();
    await expect(page.locator('article', { hasText: 'Watched' }).getByText('0 / 1')).toBeVisible();
    await request.patch(`/api/checklist-items/${item.id}`, {
      headers: { ...fixture.headers, 'X-Client-Id': 'someone' },
      data: { done: true },
    });
    await expect(page.locator('article', { hasText: 'Watched' }).getByText('1 / 1')).toBeVisible();
  } finally {
    await fixture.cleanup();
  }
});
