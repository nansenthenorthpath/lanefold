import { expect, test } from '@playwright/test';
import { OWNER, signInAs } from './support/api';

const ROADMAP = '00000000-0000-4000-8000-000000000001';
const GUTTER = 8;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('lanefold.locale', 'en'));
});

test('keeps the list view and the board off the screen edges', async ({ page }) => {
  await signInAs(page, OWNER);
  await page.goto(`/boards/${ROADMAP}?view=list`);
  const results = page.locator('.results');
  await expect(results).toBeVisible();
  await expect(page.getByRole('grid', { name: 'Search results' }).getByRole('row').first()).toBeVisible();
  const viewport = page.viewportSize()!;
  const box = (await results.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(GUTTER);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width - GUTTER);
  const total = (await page.locator('.results__total').boundingBox())!;
  expect(total.x).toBeGreaterThanOrEqual(GUTTER);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  await page.goto(`/boards/${ROADMAP}`);
  const firstColumn = page.getByRole('region').first();
  await expect(firstColumn).toBeVisible();
  const column = (await firstColumn.boundingBox())!;
  expect(column.x).toBeGreaterThanOrEqual(GUTTER);
});
