import { expect, test, type APIRequestContext } from '@playwright/test';
import { addCards, createFixture, openBoard, OWNER, signInAs, VIEWER, type Fixture } from './support/api';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('lanefold.locale', 'en'));
});

async function titles(request: APIRequestContext, fixture: Fixture, columnId: string): Promise<string[]> {
  const response = await request.get(`/api/columns/${columnId}/cards`, { headers: fixture.headers });
  const body = (await response.json()) as { items: { title: string }[] };
  return body.items.map((card) => card.title);
}

test.describe('keyboard on the board', () => {
  test.skip(({ isMobile }) => isMobile, 'keyboard dragging is a desktop interaction');

  test('Escape cancels a keyboard drag and leaves the card where it was', async ({ page, request }) => {
    const fixture = await createFixture(request, [{ name: 'Todo' }, { name: 'Doing' }]);
    await addCards(request, fixture, fixture.columns[0]!.id, ['Alpha']);
    try {
      await signInAs(page, OWNER);
      await openBoard(page, fixture.boardId);
      const card = page.locator('article', { hasText: 'Alpha' });
      await card.focus();
      await page.keyboard.press('Space');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('region', { name: 'Todo' }).locator('article')).toHaveCount(1);
      await expect(page.getByRole('region', { name: 'Doing' }).locator('article')).toHaveCount(0);
      expect(await titles(request, fixture, fixture.columns[0]!.id)).toEqual(['Alpha']);
    } finally {
      await fixture.cleanup();
    }
  });

  test('keeps focus on the card after a keyboard drag ends', async ({ page, request }) => {
    const fixture = await createFixture(request, [{ name: 'Only' }]);
    await addCards(request, fixture, fixture.columns[0]!.id, ['One', 'Two', 'Three']);
    try {
      await signInAs(page, OWNER);
      await openBoard(page, fixture.boardId);
      const card = page.getByRole('button', { name: 'Move card One' });
      await card.focus();
      await page.keyboard.press('Space');
      await page.keyboard.press('ArrowDown', { delay: 50 });
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Space');
      await expect(page.getByRole('button', { name: 'Move card One' })).toBeFocused();
    } finally {
      await fixture.cleanup();
    }
  });

  test('a viewer cannot start dragging a card with the keyboard', async ({ page, request }) => {
    const fixture = await createFixture(request, [{ name: 'Todo' }, { name: 'Doing' }], { viewer: true });
    await addCards(request, fixture, fixture.columns[0]!.id, ['Alpha']);
    try {
      await signInAs(page, VIEWER);
      await openBoard(page, fixture.boardId);
      const card = page.locator('article', { hasText: 'Alpha' });
      await card.focus();
      await page.keyboard.press('Space');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Space');
      await expect(page.getByRole('region', { name: 'Todo' }).locator('article')).toHaveCount(1);
      expect(await titles(request, fixture, fixture.columns[0]!.id)).toEqual(['Alpha']);
    } finally {
      await fixture.cleanup();
    }
  });
});

test.describe('board on a phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'phone width only');

  test('fits the 390 px viewport, scrolls the columns sideways and keeps controls reachable', async ({
    page,
    request,
  }) => {
    const fixture = await createFixture(request, [{ name: 'Todo' }, { name: 'Doing' }, { name: 'Done' }]);
    await addCards(request, fixture, fixture.columns[0]!.id, ['Alpha', 'Beta']);
    try {
      await signInAs(page, OWNER);
      await openBoard(page, fixture.boardId);
      expect(page.viewportSize()?.width).toBe(390);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      await expect(page.getByRole('region', { name: 'Todo' })).toBeVisible();
      await page.getByRole('region', { name: 'Done' }).scrollIntoViewIfNeeded();
      await expect(page.getByRole('region', { name: 'Done' })).toBeInViewport();
      const alpha = page.locator('article', { hasText: 'Alpha' });
      await alpha.scrollIntoViewIfNeeded();
      const box = await alpha.boundingBox();
      expect(box!.width).toBeGreaterThan(200);
      expect(box!.x + box!.width).toBeLessThanOrEqual(390 + 1);
    } finally {
      await fixture.cleanup();
    }
  });
});
