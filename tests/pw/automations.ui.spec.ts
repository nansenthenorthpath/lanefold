import { expect, test } from '@playwright/test';
import { addCards, createFixture, openBoard, OWNER, signInAs, token } from './support/api';

const EDITOR = 'daniel.carter@lanefold.test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!window.localStorage.getItem('lanefold.locale')) window.localStorage.setItem('lanefold.locale', 'en');
  });
});

async function gotoAutomations(page: import('@playwright/test').Page, boardId: string) {
  await page.evaluate((id) => {
    window.history.pushState({}, '', `/boards/${id}/automations`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, boardId);
}

test('builds a rule in the interface, runs it in the background and shows it in the log', async ({
  page,
  request,
  isMobile,
}) => {
  test.skip(isMobile, 'the rule builder is checked on desktop');
  const fixture = await createFixture(request, [{ name: 'Todo' }, { name: 'Done', isDone: true }]);
  const [cardId] = await addCards(request, fixture, fixture.columns[0]!.id, ['Finish me']);
  try {
    await signInAs(page, OWNER);
    await openBoard(page, fixture.boardId);
    await page.getByRole('link', { name: 'Automations' }).click();
    await page.getByRole('button', { name: 'New rule' }).click();
    const dialog = page.getByRole('dialog', { name: 'New rule' });
    await dialog.getByLabel('Rule name').fill('Wrap up');
    await dialog.getByLabel('When').first().selectOption('card.moved');
    await dialog.getByLabel('Moved to column').selectOption({ label: 'Done' });
    await dialog.getByLabel('Then').first().selectOption('priority');
    await dialog.getByRole('combobox', { name: 'Priority' }).selectOption('LOW');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('heading', { name: 'Wrap up' })).toBeVisible();
    await expect(page.getByText('a card is moved to «Done»')).toBeVisible();
    await page.screenshot({ path: `test-results/automations-${test.info().project.name}.png` });

    await request.post(`/api/cards/${cardId}/move`, {
      headers: fixture.headers,
      data: { columnId: fixture.columns[1]!.id },
    });
    await page.getByRole('tab', { name: 'Log' }).click();
    await expect(page.getByRole('row', { name: /Wrap up/ }).getByText('Done', { exact: true })).toBeVisible({
      timeout: 15_000,
    });
    await expect
      .poll(
        async () =>
          (
            (await (await request.get(`/api/cards/${cardId}`, { headers: fixture.headers })).json()) as {
              priority: string;
            }
          ).priority,
      )
      .toBe('LOW');

    await page.getByRole('tab', { name: 'Rules' }).click();
    await page.getByRole('checkbox', { name: 'Enabled' }).uncheck();
    await expect(page.getByText('Disabled')).toBeVisible();
  } finally {
    await fixture.cleanup();
  }
});

test('shows a failed run in the log and tells the owner in the notification list', async ({
  page,
  request,
  isMobile,
}) => {
  test.skip(isMobile, 'long background flow is checked on desktop');
  const fixture = await createFixture(request, [{ name: 'Todo' }, { name: 'Full', wipLimit: 1 }]);
  await addCards(request, fixture, fixture.columns[1]!.id, ['Occupant']);
  await request.post(`/api/boards/${fixture.boardId}/automations`, {
    headers: fixture.headers,
    data: {
      name: 'Push to full column',
      trigger: { type: 'card.created' },
      actions: [{ type: 'move', columnId: fixture.columns[1]!.id }],
    },
  });
  try {
    await signInAs(page, OWNER);
    await openBoard(page, fixture.boardId);
    await request.post(`/api/boards/${fixture.boardId}/cards`, {
      headers: fixture.headers,
      data: { title: 'Will not fit', columnId: fixture.columns[0]!.id },
    });
    await gotoAutomations(page, fixture.boardId);
    await page.getByRole('tab', { name: 'Log' }).click();
    const row = page.getByRole('row', { name: /Push to full column/ });
    await expect(row.getByText('Failed')).toBeVisible({ timeout: 15_000 });
    await expect(row.getByText(/at most 1 cards/)).toBeVisible();
    await page.getByLabel('Filter by result').selectOption('SUCCESS');
    await expect(page.getByText('Nothing has run yet.')).toBeVisible();

    await page.getByRole('button', { name: /Open notifications/ }).click();
    await expect(
      page.getByRole('dialog', { name: 'Notifications' }).getByText(/Automation «Push to full column» failed/),
    ).toBeVisible();
  } finally {
    await fixture.cleanup();
  }
});

test('keeps the automation screen away from editors', async ({ page, request }) => {
  const fixture = await createFixture(request, [{ name: 'Todo' }]);
  await request.post(`/api/boards/${fixture.boardId}/members`, {
    headers: fixture.headers,
    data: { email: EDITOR, role: 'EDITOR' },
  });
  void token;
  try {
    await signInAs(page, EDITOR);
    await openBoard(page, fixture.boardId);
    await expect(page.getByRole('link', { name: 'Automations' })).toHaveCount(0);
    await gotoAutomations(page, fixture.boardId);
    await expect(page.getByRole('heading', { name: 'No access to this board' })).toBeVisible();
  } finally {
    await fixture.cleanup();
  }
});
