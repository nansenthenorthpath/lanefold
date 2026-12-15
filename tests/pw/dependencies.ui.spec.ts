import { expect, test } from '@playwright/test';
import { addCards, createFixture, dragTo, openBoard, OWNER, signInAs } from './support/api';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!window.localStorage.getItem('lanefold.locale')) window.localStorage.setItem('lanefold.locale', 'en');
  });
});

test('links cards in the panel, shows counts on the tiles and refuses a cycle with its path', async ({
  page,
  request,
}) => {
  const fixture = await createFixture(request, [{ name: 'Todo' }]);
  await addCards(request, fixture, fixture.columns[0]!.id, ['Design API', 'Build API', 'Ship API']);
  try {
    await signInAs(page, OWNER);
    await openBoard(page, fixture.boardId);
    await page.locator('article', { hasText: 'Build API' }).click();
    const panel = page.getByRole('complementary', { name: 'Card details' });
    await panel.getByRole('tab', { name: 'Dependencies' }).click();

    await panel.getByLabel('Add a card that blocks this one').fill('Design');
    await panel.getByRole('button', { name: 'Design API', exact: true }).click();
    await expect(panel.getByRole('listitem').filter({ hasText: 'Design API' })).toBeVisible();

    await panel.getByLabel('Add a card this one blocks').fill('Ship');
    await panel.getByRole('button', { name: 'Ship API', exact: true }).click();
    await expect(panel.getByRole('listitem').filter({ hasText: 'Ship API' })).toBeVisible();

    const build = page.locator('article', { hasText: 'Build API' });
    await expect(build.getByText('Blocked by 1 unfinished card')).toBeAttached();
    await expect(build.getByText('Blocks 1 card')).toBeAttached();
    await expect(page.locator('article', { hasText: 'Design API' }).getByText('Blocks 1 card')).toBeAttached();
    await page.screenshot({ path: `test-results/dependencies-${test.info().project.name}.png` });

    await panel.getByLabel('Add a card that blocks this one').fill('Ship');
    await panel.getByRole('button', { name: 'Ship API', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'This would create a cycle' })).toContainText(
      '«Ship API» → «Build API» → «Ship API»',
    );

    await panel.getByRole('button', { name: 'Remove link to Design API' }).click();
    await expect(panel.getByRole('listitem').filter({ hasText: 'Design API' })).toHaveCount(0);
    await expect(build.getByText('Blocked by 1 unfinished card')).toHaveCount(0);
  } finally {
    await fixture.cleanup();
  }
});

test.describe('on the board', () => {
  test.skip(({ isMobile }) => isMobile, 'drag and drop runs on the desktop viewport');

  test('keeps a blocked card out of the completing column until its blocker is done', async ({ page, request }) => {
    const fixture = await createFixture(request, [{ name: 'Todo' }, { name: 'Done', isDone: true }]);
    const ids = await addCards(request, fixture, fixture.columns[0]!.id, ['Blocker', 'Waiting']);
    await request.post(`/api/cards/${ids[0]}/blocks`, { headers: fixture.headers, data: { blockedId: ids[1] } });
    try {
      await signInAs(page, OWNER);
      await openBoard(page, fixture.boardId);
      const done = page.getByRole('region', { name: 'Done' });
      const target = await done.boundingBox();

      await dragTo(page, page.locator('article', { hasText: 'Waiting' }), {
        x: target!.x + target!.width / 2,
        y: target!.y + 160,
      });
      await expect(
        page.getByRole('status').filter({ hasText: 'blocked by cards that are not finished' }),
      ).toContainText('«Blocker»');
      await expect(page.getByRole('region', { name: 'Todo' }).locator('article', { hasText: 'Waiting' })).toBeVisible();

      await dragTo(page, page.locator('article', { hasText: 'Blocker' }), {
        x: target!.x + target!.width / 2,
        y: target!.y + 160,
      });
      await expect(done.locator('article', { hasText: 'Blocker' })).toBeVisible();
      await expect
        .poll(
          async () =>
            (
              (await (await request.get(`/api/cards/${ids[1]}`, { headers: fixture.headers })).json()) as {
                openBlockers: number;
              }
            ).openBlockers,
        )
        .toBe(0);
      await expect(page.locator('article', { hasText: 'Waiting' }).getByText(/Blocked by/)).toHaveCount(0);

      await dragTo(page, page.locator('article', { hasText: 'Waiting' }), {
        x: target!.x + target!.width / 2,
        y: target!.y + 160,
      });
      await expect(done.locator('article', { hasText: 'Waiting' })).toBeVisible();
    } finally {
      await fixture.cleanup();
    }
  });

  test('filters the search by blocked state with counters', async ({ page, request }) => {
    const fixture = await createFixture(request, [{ name: 'Todo' }]);
    const ids = await addCards(request, fixture, fixture.columns[0]!.id, ['Needs help', 'Helper', 'Free']);
    await request.post(`/api/cards/${ids[1]}/blocks`, { headers: fixture.headers, data: { blockedId: ids[0] } });
    try {
      await signInAs(page, OWNER);
      await openBoard(page, fixture.boardId);
      await page.getByRole('button', { name: /Filters/ }).click();
      const group = page.getByRole('group', { name: 'Blocking' });
      await expect(group.locator('label', { hasText: 'Not blocked' }).locator('.facet__count')).toHaveText('2');
      await group.getByRole('checkbox', { name: /^Blocked/ }).click();
      await expect(page.locator('.result')).toHaveCount(1);
      await expect(page.locator('.result', { hasText: 'Needs help' })).toBeVisible();
    } finally {
      await fixture.cleanup();
    }
  });
});
