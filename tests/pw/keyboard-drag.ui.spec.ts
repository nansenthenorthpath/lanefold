import { expect, test } from '@playwright/test';
import { addCards, createFixture, openBoard, OWNER, signInAs } from './support/api';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!window.localStorage.getItem('lanefold.locale')) window.localStorage.setItem('lanefold.locale', 'en');
  });
});

test.describe('keyboard', () => {
  test.skip(({ isMobile }) => isMobile, 'keyboard dragging is a desktop interaction');

  test('moves a card to the next column and down inside a column with the arrow keys', async ({ page, request }) => {
    const fixture = await createFixture(request, [{ name: 'Todo' }, { name: 'Doing' }]);
    await addCards(request, fixture, fixture.columns[0]!.id, ['Alpha']);
    await addCards(request, fixture, fixture.columns[1]!.id, ['One', 'Two', 'Three']);
    try {
      await signInAs(page, OWNER);
      await openBoard(page, fixture.boardId);
      const alpha = page.locator('article', { hasText: 'Alpha' });
      await alpha.focus();
      await page.keyboard.press('Space');
      await page.waitForTimeout(150);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(150);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(150);
      await page.keyboard.press('Space');
      await expect(page.getByRole('region', { name: 'Doing' }).locator('article').first()).toContainText('One');
      await expect
        .poll(async () => {
          const body = (await (
            await request.get(`/api/columns/${fixture.columns[1]!.id}/cards`, { headers: fixture.headers })
          ).json()) as {
            items: { title: string }[];
          };
          return body.items.map((card) => card.title);
        })
        .toEqual(['One', 'Alpha', 'Two', 'Three']);
    } finally {
      await fixture.cleanup();
    }
  });

  test('returns focus to the card after the panel closes', async ({ page, request }) => {
    const fixture = await createFixture(request, [{ name: 'Todo' }]);
    await addCards(request, fixture, fixture.columns[0]!.id, ['Focus me']);
    try {
      await signInAs(page, OWNER);
      await openBoard(page, fixture.boardId);
      const tile = page.locator('article', { hasText: 'Focus me' });
      await tile.focus();
      await page.keyboard.press('Enter');
      const panel = page.getByRole('complementary', { name: 'Card details' });
      await expect(panel).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
      await expect(tile).toBeFocused();
    } finally {
      await fixture.cleanup();
    }
  });
  test('announces each step to screen readers and cancels with Escape', async ({ page, request }) => {
    const fixture = await createFixture(request, [{ name: 'Todo' }, { name: 'Doing' }]);
    await addCards(request, fixture, fixture.columns[0]!.id, ['Alpha']);
    await addCards(request, fixture, fixture.columns[1]!.id, ['One', 'Two']);
    try {
      await signInAs(page, OWNER);
      await openBoard(page, fixture.boardId);
      const announcer = page.getByTestId('drag-announcer');
      await page.locator('article', { hasText: 'Alpha' }).focus();
      await page.keyboard.press('Space');
      await expect(announcer).toHaveText(
        'Picked up «Alpha», column Todo, position 1 of 1. Use the arrow keys to move it.',
      );
      await page.waitForTimeout(150);
      await page.keyboard.press('ArrowRight');
      await expect(announcer).toContainText('«Alpha»: column Doing, position');
      await page.waitForTimeout(150);
      await page.keyboard.press('Escape');
      await expect(announcer).toHaveText('Move cancelled, «Alpha» stays in column Todo.');
      await expect(page.getByRole('region', { name: 'Todo' }).locator('article')).toHaveCount(1);
      await expect(page.getByRole('region', { name: 'Doing' }).locator('article')).toHaveCount(2);

      await page.locator('article', { hasText: 'Alpha' }).focus();
      await page.keyboard.press('Space');
      await page.waitForTimeout(150);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(150);
      await page.keyboard.press('Space');
      await expect(announcer).toContainText('Dropped «Alpha» in column Doing, position');
    } finally {
      await fixture.cleanup();
    }
  });

  test('refuses to drop into a full column and keeps the order of the others', async ({ page, request }) => {
    const fixture = await createFixture(request, [{ name: 'Todo' }, { name: 'Tiny', wipLimit: 1 }]);
    await addCards(request, fixture, fixture.columns[0]!.id, ['Alpha']);
    await addCards(request, fixture, fixture.columns[1]!.id, ['Occupant']);
    try {
      await signInAs(page, OWNER);
      await openBoard(page, fixture.boardId);
      const announcer = page.getByTestId('drag-announcer');
      await page.locator('article', { hasText: 'Alpha' }).focus();
      await page.keyboard.press('Space');
      await page.waitForTimeout(150);
      await page.keyboard.press('ArrowRight');
      await expect(announcer).toHaveText('Column Tiny is full, the card cannot be dropped there.');
      await page.waitForTimeout(150);
      await page.keyboard.press('Space');
      await expect(announcer).toHaveText('«Alpha» was not moved because column Tiny is full.');
      await expect(page.getByRole('region', { name: 'Todo' }).locator('article')).toHaveCount(1);
      await expect(page.getByRole('region', { name: 'Tiny' }).locator('article')).toHaveCount(1);
      const body = (await (
        await request.get(`/api/columns/${fixture.columns[1]!.id}/cards`, { headers: fixture.headers })
      ).json()) as { items: { title: string }[] };
      expect(body.items.map((card) => card.title)).toEqual(['Occupant']);
    } finally {
      await fixture.cleanup();
    }
  });
});
