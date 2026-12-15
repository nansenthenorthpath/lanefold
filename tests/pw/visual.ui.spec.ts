import { expect, test, type Page } from '@playwright/test';
import { addCards, createFixture, openBoard, OWNER, signInAs } from './support/api';

async function prepare(page: Page, theme: 'light' | 'dark', locale: 'en' | 'uk') {
  await page.addInitScript(
    ([themeValue, localeValue]) => {
      window.localStorage.setItem('lanefold.theme', themeValue as string);
      window.localStorage.setItem('lanefold.locale', localeValue as string);
    },
    [theme, locale],
  );
}

test.describe('visual snapshots', () => {
  for (const theme of ['light', 'dark'] as const) {
    for (const locale of ['en', 'uk'] as const) {
      test(`board, list and card panel in ${theme} / ${locale}`, async ({ page, request }) => {
        const fixture = await createFixture(request, [{ name: 'To do' }, { name: 'Doing', wipLimit: 3 }]);
        await request.patch(`/api/boards/${fixture.boardId}`, {
          headers: fixture.headers,
          data: { name: 'Snapshot board' },
        });
        await addCards(request, fixture, fixture.columns[0]!.id, [
          'Write the release notes',
          'Fix the sign-in redirect',
        ]);
        await addCards(request, fixture, fixture.columns[1]!.id, ['Review the import report']);
        try {
          await prepare(page, theme, locale);
          await signInAs(page, OWNER);
          await openBoard(page, fixture.boardId);
          await expect(page.locator('article', { hasText: 'Review the import report' })).toBeVisible();
          await page.waitForTimeout(500);
          const name = `${theme}-${locale}`;
          const mask = [page.locator('.presence'), page.locator('.sidebar, [aria-label="Sidebar"]')];
          await expect(page).toHaveScreenshot(`board-${name}.png`, {
            mask,
            maxDiffPixelRatio: 0.02,
            animations: 'disabled',
          });

          await page.evaluate((id) => {
            window.history.pushState({}, '', `/boards/${id}?view=list`);
            window.dispatchEvent(new PopStateEvent('popstate'));
          }, fixture.boardId);
          await expect(page.getByRole('grid')).toBeVisible();
          await page.waitForTimeout(300);
          await expect(page).toHaveScreenshot(`list-${name}.png`, {
            mask,
            maxDiffPixelRatio: 0.02,
            animations: 'disabled',
          });

          await page.locator('[role=row]', { hasText: 'Write the release notes' }).click();
          await expect(page.getByRole('complementary', { name: /Card details|Деталі картки/ })).toBeVisible();
          await page.waitForTimeout(500);
          await expect(page).toHaveScreenshot(`panel-${name}.png`, {
            mask,
            maxDiffPixelRatio: 0.02,
            animations: 'disabled',
          });
        } finally {
          await fixture.cleanup();
        }
      });
    }
  }
});
