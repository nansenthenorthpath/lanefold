import { expect, test } from '@playwright/test';
import { addCards, createFixture, openBoard, OWNER, signInAs } from './support/api';

const COLLEAGUE = 'sophia.morgan@lanefold.test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('lanefold.locale', 'en'));
});

test.describe('presence', () => {
  test.skip(({ isMobile }) => isMobile, 'two-browser scenario runs on desktop');

  test('shows who is viewing the board and who is editing a card', async ({ page, browser, request }) => {
    const fixture = await createFixture(request, [{ name: 'Todo' }]);
    await request.post(`/api/boards/${fixture.boardId}/members`, {
      headers: fixture.headers,
      data: { email: COLLEAGUE, role: 'EDITOR' },
    });
    await addCards(request, fixture, fixture.columns[0]!.id, ['Shared card']);
    const other = await browser.newContext({ baseURL: test.info().project.use.baseURL });
    try {
      await signInAs(page, OWNER);
      await openBoard(page, fixture.boardId);
      await expect(page.locator('article', { hasText: 'Shared card' })).toBeVisible();
      await expect(page.getByRole('list', { name: /viewing this board/ })).toHaveCount(0);

      const colleague = await other.newPage();
      await colleague.addInitScript(() => window.localStorage.setItem('lanefold.locale', 'en'));
      await signInAs(colleague, COLLEAGUE);
      await openBoard(colleague, fixture.boardId);
      await expect(colleague.locator('article', { hasText: 'Shared card' })).toBeVisible();

      const viewers = page.getByRole('list', { name: '1 other person is viewing this board' });
      await expect(viewers).toBeVisible();
      await expect(viewers).toContainText('Sophia Morgan');

      await colleague.locator('article', { hasText: 'Shared card' }).click();
      await expect(
        page.locator('article', { hasText: 'Shared card' }).getByText(/is editing this card/),
      ).toBeAttached();

      await page.locator('article', { hasText: 'Shared card' }).click();
      await expect(page.getByRole('status').filter({ hasText: /is editing this card/ })).toBeVisible();

      await colleague.close();
      await expect(page.getByRole('list', { name: /viewing this board/ })).toHaveCount(0);
      await expect(page.getByRole('status').filter({ hasText: /is editing this card/ })).toHaveCount(0);
    } finally {
      await other.close();
      await fixture.cleanup();
    }
  });
});
