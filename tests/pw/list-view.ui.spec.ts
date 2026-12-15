import { expect, test } from '@playwright/test';
import { addCards, createFixture, openBoard, OWNER, signInAs } from './support/api';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('lanefold.locale', 'en'));
});

test.describe('list view', () => {
  test.skip(({ isMobile }) => isMobile, 'keyboard navigation is a desktop interaction');

  test('is a dense table that moves with J and K and opens a card with Enter', async ({ page, request }) => {
    const fixture = await createFixture(request, [{ name: 'Todo' }]);
    await addCards(request, fixture, fixture.columns[0]!.id, ['Third row', 'Second row', 'First row']);
    try {
      await signInAs(page, OWNER);
      await openBoard(page, fixture.boardId);
      await page.getByRole('button', { name: 'List' }).click();
      const grid = page.getByRole('grid', { name: 'Search results' });
      await expect(grid.getByRole('row')).toHaveCount(3);
      await expect(page.getByText('Title', { exact: true })).toBeVisible();
      const rowHeight = (await grid.getByRole('row').first().boundingBox())!.height;
      expect(rowHeight).toBeLessThanOrEqual(48);

      await grid.focus();
      const active = async () =>
        grid.evaluate(
          (element) => document.getElementById(element.getAttribute('aria-activedescendant') ?? '')?.textContent ?? '',
        );
      await expect.poll(active).toContain('First row');
      await page.keyboard.press('j');
      await expect.poll(active).toContain('Second row');
      await page.keyboard.press('j');
      await page.keyboard.press('j');
      await expect.poll(active).toContain('Third row');
      await page.keyboard.press('k');
      await expect.poll(active).toContain('Second row');

      await page.keyboard.press('Enter');
      await expect(page.getByRole('complementary', { name: 'Card details' })).toBeVisible();
      await expect(page.getByRole('textbox', { name: /Title/ }).first()).toHaveValue('Second row');
    } finally {
      await fixture.cleanup();
    }
  });
});
