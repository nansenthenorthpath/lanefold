import { expect, test } from '@playwright/test';
import { addCards, createFixture, dragTo, openBoard, OWNER, signInAs } from './support/api';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('lanefold.locale', 'en'));
});

test.describe('undo', () => {
  test.skip(({ isMobile }) => isMobile, 'keyboard shortcuts are a desktop interaction');

  test('undoes the last moves one after another with Ctrl+Z', async ({ page, request }) => {
    const fixture = await createFixture(request, [{ name: 'Todo' }, { name: 'Doing' }]);
    await addCards(request, fixture, fixture.columns[0]!.id, ['Alpha', 'Beta']);
    try {
      await signInAs(page, OWNER);
      await openBoard(page, fixture.boardId);
      const doing = page.getByRole('region', { name: 'Doing' });
      const todo = page.getByRole('region', { name: 'Todo' });
      for (const title of ['Alpha', 'Beta']) {
        const box = await doing.boundingBox();
        await dragTo(page, page.locator('article', { hasText: title }), {
          x: box!.x + box!.width / 2,
          y: box!.y + 160,
        });
        await expect(doing.locator('article', { hasText: title })).toHaveCount(1);
        await expect(page.getByRole('status').filter({ hasText: `“${title}” moved to Doing` })).toBeVisible();
      }
      await expect(todo.locator('article')).toHaveCount(0);

      await page.locator('body').click({ position: { x: 5, y: 5 } });
      await page.keyboard.press('Control+z');
      await expect(todo.locator('article')).toHaveCount(1);
      await expect(todo.locator('article')).toContainText('Beta');
      await page.keyboard.press('Control+z');
      await expect(todo.locator('article')).toHaveCount(2);
      await expect(doing.locator('article')).toHaveCount(0);

      await expect
        .poll(async () => {
          const body = (await (
            await request.get(`/api/columns/${fixture.columns[0]!.id}/cards`, { headers: fixture.headers })
          ).json()) as { items: { title: string }[] };
          return body.items.map((card) => card.title);
        })
        .toEqual(['Alpha', 'Beta']);
    } finally {
      await fixture.cleanup();
    }
  });
});
