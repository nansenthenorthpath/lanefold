import { expect, test } from '@playwright/test';
import { addCards, createFixture, openBoard, OWNER, signInAs } from './support/api';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('lanefold.locale', 'en'));
});

test.describe('saved filters', () => {
  test.skip(({ isMobile }) => isMobile, 'the filter panel is covered on the desktop viewport');

  test('saves, applies, renames and deletes a filter that survives a reload', async ({ page, request }) => {
    const fixture = await createFixture(request, [{ name: 'Todo' }]);
    await addCards(request, fixture, fixture.columns[0]!.id, ['Login bug', 'Billing page']);
    try {
      await signInAs(page, OWNER);
      await openBoard(page, fixture.boardId);
      await page.getByRole('button', { name: 'Filters' }).click();
      const panel = page.getByRole('complementary', { name: 'Filters' });
      await expect(panel.getByText('No saved filters on this board yet.')).toBeVisible();

      await page.getByRole('searchbox', { name: /Search/ }).fill('login');
      await expect(page.locator('article', { hasText: 'Billing page' })).toHaveCount(0);
      await panel.getByRole('textbox', { name: 'Name for the current filters' }).fill('Login only');
      await panel.getByRole('button', { name: 'Save' }).click();
      await expect(panel.getByRole('button', { name: 'Login only', exact: true })).toBeVisible();

      await page.getByRole('button', { name: 'Clear search' }).click();
      await expect(page.getByText('Billing page')).toBeVisible();

      await page.reload();
      await page.getByRole('button', { name: 'Filters' }).click();
      await panel.getByRole('button', { name: 'Login only', exact: true }).click();
      await expect(page.getByText('Billing page')).toHaveCount(0);
      await expect(page.getByText('Login bug')).toBeVisible();

      await panel.getByRole('button', { name: 'Rename' }).click();
      const input = panel.getByRole('textbox', { name: 'Rename' });
      await input.fill('Only login');
      await input.press('Enter');
      await expect(panel.getByRole('button', { name: 'Only login', exact: true })).toBeVisible();

      await panel.getByRole('button', { name: 'Delete «Only login»' }).click();
      await expect(panel.getByText('No saved filters on this board yet.')).toBeVisible();
    } finally {
      await fixture.cleanup();
    }
  });
});
