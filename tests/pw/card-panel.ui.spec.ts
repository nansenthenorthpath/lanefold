import { expect, test } from '@playwright/test';
import { addCards, createFixture, openBoard, OWNER, signInAs, VIEWER } from './support/api';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!window.localStorage.getItem('lanefold.locale')) window.localStorage.setItem('lanefold.locale', 'en');
  });
});

async function cardOf(
  request: import('@playwright/test').APIRequestContext,
  headers: Record<string, string>,
  id: string,
) {
  return (await (await request.get(`/api/cards/${id}`, { headers })).json()) as {
    title: string;
    description: string;
    priority: string;
    version: number;
    custom: Record<string, unknown>;
    labelIds: string[];
    assigneeId: string | null;
  };
}

test('edits every kind of field in the side panel and saves them', async ({ page, request }) => {
  const fixture = await createFixture(request, [{ name: 'Todo' }]);
  const [cardId] = await addCards(request, fixture, fixture.columns[0]!.id, ['Edit me']);
  await request.post(`/api/boards/${fixture.boardId}/custom-fields`, {
    headers: fixture.headers,
    data: { key: 'points', name: 'Story points', type: 'NUMBER' },
  });
  await request.post(`/api/boards/${fixture.boardId}/custom-fields`, {
    headers: fixture.headers,
    data: { key: 'team', name: 'Team', type: 'SELECT', options: ['Platform', 'Growth'] },
  });
  try {
    await signInAs(page, OWNER);
    await openBoard(page, fixture.boardId);
    await page.locator('article', { hasText: 'Edit me' }).click();
    const panel = page.getByRole('complementary', { name: 'Card details' });
    await expect(panel.getByLabel('Title')).toHaveValue('Edit me');
    await expect(page).toHaveURL(/card=/);

    await panel.getByLabel('Title').fill('Edited in the panel');
    await panel.getByLabel('Description').fill('A longer description');
    await panel.getByLabel('Priority').selectOption('URGENT');
    await panel.getByLabel('Assignee').selectOption({ label: 'Олена Шевченко' });
    await panel.getByLabel('Story points').fill('8');
    await panel.getByLabel('Team').selectOption('Growth');
    await panel.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Changes saved' })).toBeVisible();

    const saved = await cardOf(request, fixture.headers, cardId!);
    expect(saved).toMatchObject({
      title: 'Edited in the panel',
      description: 'A longer description',
      priority: 'URGENT',
      version: 2,
    });
    expect(saved.custom).toEqual({ points: 8, team: 'Growth' });
    expect(saved.assigneeId).not.toBeNull();
    await expect(page.locator('article', { hasText: 'Edited in the panel' })).toBeVisible();
    await page.screenshot({ path: `test-results/card-panel-${test.info().project.name}.png` });

    await panel.getByRole('tab', { name: 'History' }).click();
    await expect(panel.getByText('Priority')).toBeVisible();
    await expect(panel.getByText('Urgent')).toBeVisible();
  } finally {
    await fixture.cleanup();
  }
});

test('shows a validation message and sends nothing for an empty title', async ({ page, request }) => {
  const fixture = await createFixture(request, [{ name: 'Todo' }]);
  const [cardId] = await addCards(request, fixture, fixture.columns[0]!.id, ['Keep me']);
  try {
    await signInAs(page, OWNER);
    await openBoard(page, fixture.boardId);
    await page.locator('article', { hasText: 'Keep me' }).click();
    const panel = page.getByRole('complementary', { name: 'Card details' });
    await panel.getByLabel('Title').fill('   ');
    await panel.getByRole('button', { name: 'Save changes' }).click();
    await expect(panel.getByText('Enter a name')).toBeVisible();
    expect((await cardOf(request, fixture.headers, cardId!)).title).toBe('Keep me');
  } finally {
    await fixture.cleanup();
  }
});

test('lets the user take the other version after a conflicting edit', async ({ page, request }) => {
  const fixture = await createFixture(request, [{ name: 'Todo' }]);
  const [cardId] = await addCards(request, fixture, fixture.columns[0]!.id, ['Shared card']);
  try {
    await signInAs(page, OWNER);
    await openBoard(page, fixture.boardId);
    await page.locator('article', { hasText: 'Shared card' }).click();
    const panel = page.getByRole('complementary', { name: 'Card details' });
    await panel.getByLabel('Title').fill('My title');

    await request.patch(`/api/cards/${cardId}`, {
      headers: { ...fixture.headers, 'X-Client-Id': 'other-person' },
      data: { version: 1, title: 'Their title' },
    });
    await expect(panel.getByText('Someone else changed this card while you were editing.')).toBeVisible();

    await panel.getByRole('button', { name: 'Save changes' }).click();
    const dialog = page.getByRole('dialog', { name: 'Someone else changed this card' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('cell', { name: 'Their title' })).toBeVisible();
    await expect(dialog.getByRole('cell', { name: 'My title' })).toBeVisible();
    await page.screenshot({ path: `test-results/card-conflict-${test.info().project.name}.png` });

    await dialog.getByRole('button', { name: 'Take theirs' }).click();
    await expect(panel.getByLabel('Title')).toHaveValue('Their title');
    expect((await cardOf(request, fixture.headers, cardId!)).title).toBe('Their title');
  } finally {
    await fixture.cleanup();
  }
});

test('lets the user overwrite the other version after a conflicting edit', async ({ page, request }) => {
  const fixture = await createFixture(request, [{ name: 'Todo' }]);
  const [cardId] = await addCards(request, fixture, fixture.columns[0]!.id, ['Contested']);
  try {
    await signInAs(page, OWNER);
    await openBoard(page, fixture.boardId);
    await page.locator('article', { hasText: 'Contested' }).click();
    const panel = page.getByRole('complementary', { name: 'Card details' });
    await panel.getByLabel('Title').fill('Mine wins');
    await request.patch(`/api/cards/${cardId}`, {
      headers: { ...fixture.headers, 'X-Client-Id': 'other-person' },
      data: { version: 1, title: 'Theirs' },
    });
    await expect(panel.getByText('Someone else changed this card while you were editing.')).toBeVisible();
    await panel.getByRole('button', { name: 'Save changes' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Overwrite with mine' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Changes saved' })).toBeVisible();
    const saved = await cardOf(request, fixture.headers, cardId!);
    expect(saved.title).toBe('Mine wins');
    expect(saved.version).toBe(3);
  } finally {
    await fixture.cleanup();
  }
});

test('shows a read-only panel to a viewer', async ({ page, request }) => {
  const fixture = await createFixture(request, [{ name: 'Todo' }], { viewer: true });
  await addCards(request, fixture, fixture.columns[0]!.id, ['Viewer sees this']);
  try {
    await signInAs(page, VIEWER);
    await openBoard(page, fixture.boardId);
    await page.locator('article', { hasText: 'Viewer sees this' }).click();
    const panel = page.getByRole('complementary', { name: 'Card details' });
    await expect(panel.getByLabel('Title')).toBeDisabled();
    await expect(panel.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Delete card' })).toHaveCount(0);
    await expect(panel.getByText('You can view this card but not change it.')).toBeVisible();
  } finally {
    await fixture.cleanup();
  }
});

test('opens from a shared link and closes with Escape', async ({ page, request }) => {
  const fixture = await createFixture(request, [{ name: 'Todo' }]);
  const [cardId] = await addCards(request, fixture, fixture.columns[0]!.id, ['Linked card']);
  try {
    await signInAs(page, OWNER);
    await page.evaluate(
      ({ board, card }) => {
        window.history.pushState({}, '', `/boards/${board}?card=${card}`);
        window.dispatchEvent(new PopStateEvent('popstate'));
      },
      { board: fixture.boardId, card: cardId },
    );
    const panel = page.getByRole('complementary', { name: 'Card details' });
    await expect(panel.getByLabel('Title')).toHaveValue('Linked card');
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(page).not.toHaveURL(/card=/);
  } finally {
    await fixture.cleanup();
  }
});

test('deletes a card after confirmation', async ({ page, request }) => {
  const fixture = await createFixture(request, [{ name: 'Todo' }]);
  const [cardId] = await addCards(request, fixture, fixture.columns[0]!.id, ['Doomed']);
  try {
    await signInAs(page, OWNER);
    await openBoard(page, fixture.boardId);
    await page.locator('article', { hasText: 'Doomed' }).click();
    await page
      .getByRole('complementary', { name: 'Card details' })
      .getByRole('button', { name: 'Delete card' })
      .click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete card' }).click();
    await expect(page.locator('article', { hasText: 'Doomed' })).toHaveCount(0);
    expect((await request.get(`/api/cards/${cardId}`, { headers: fixture.headers })).status()).toBe(404);
  } finally {
    await fixture.cleanup();
  }
});

test('fills the screen on a phone', async ({ page, request, isMobile }) => {
  test.skip(!isMobile, 'phone layout only');
  const fixture = await createFixture(request, [{ name: 'Todo' }]);
  await addCards(request, fixture, fixture.columns[0]!.id, ['Phone card']);
  try {
    await signInAs(page, OWNER);
    await openBoard(page, fixture.boardId);
    await page.locator('article', { hasText: 'Phone card' }).tap();
    const box = await page.getByRole('complementary', { name: 'Card details' }).boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(388);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  } finally {
    await fixture.cleanup();
  }
});
