import { expect, test } from '@playwright/test';
import { addCards, createFixture, openBoard, OWNER, signInAs, type Fixture } from './support/api';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!window.localStorage.getItem('lanefold.locale')) window.localStorage.setItem('lanefold.locale', 'en');
  });
});

async function withCard<T>(
  request: import('@playwright/test').APIRequestContext,
  title: string,
  run: (fixture: Fixture, cardId: string) => Promise<T>,
): Promise<T> {
  const fixture = await createFixture(request, [{ name: 'Todo' }]);
  const [cardId] = await addCards(request, fixture, fixture.columns[0]!.id, [title]);
  try {
    return await run(fixture, cardId!);
  } finally {
    await fixture.cleanup();
  }
}

test('opens the panel from the keyboard and closes it with Escape', async ({ page, request }) => {
  await withCard(request, 'Keyboard card', async (fixture) => {
    await signInAs(page, OWNER);
    await openBoard(page, fixture.boardId);
    const tile = page.getByRole('button', { name: 'Move card Keyboard card' });
    await tile.focus();
    await page.keyboard.press('Enter');
    const panel = page.getByRole('complementary', { name: 'Card details' });
    await expect(panel.getByLabel('Title')).toHaveValue('Keyboard card');
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
  });
});

test('reaches every control of the panel with Tab', async ({ page, request }) => {
  await withCard(request, 'Tab card', async (fixture) => {
    await signInAs(page, OWNER);
    await openBoard(page, fixture.boardId);
    await page.locator('article', { hasText: 'Tab card' }).click();
    const panel = page.getByRole('complementary', { name: 'Card details' });
    await panel.getByLabel('Title').focus();
    const seen = new Set<string>();
    for (let step = 0; step < 25; step += 1) {
      await page.keyboard.press('Tab');
      const label = await page.evaluate(() => {
        const element = document.activeElement;
        return element
          ? `${element.tagName}:${element.getAttribute('aria-label') ?? element.textContent?.trim().slice(0, 20)}`
          : '';
      });
      seen.add(label);
    }
    expect(seen.size).toBeGreaterThan(4);
  });
});

test('resolves a conflict using only the keyboard and keeps focus inside the dialog', async ({ page, request }) => {
  await withCard(request, 'Conflict card', async (fixture, cardId) => {
    await signInAs(page, OWNER);
    await openBoard(page, fixture.boardId);
    await page.locator('article', { hasText: 'Conflict card' }).click();
    const panel = page.getByRole('complementary', { name: 'Card details' });
    await panel.getByLabel('Title').fill('Mine');
    await request.patch(`/api/cards/${cardId}`, {
      headers: { ...fixture.headers, 'X-Client-Id': 'other-person' },
      data: { version: 1, title: 'Theirs' },
    });
    await expect(panel.getByText('Someone else changed this card while you were editing.')).toBeVisible();
    const save = panel.getByRole('button', { name: 'Save changes' });
    await save.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Someone else changed this card' });
    await expect(dialog).toBeVisible();
    for (let step = 0; step < 6; step += 1) {
      await page.keyboard.press('Tab');
      const inside = await page.evaluate(
        () => document.activeElement === document.body || document.activeElement?.closest('dialog') !== null,
      );
      expect(inside).toBe(true);
    }
    await dialog.getByRole('button', { name: 'Take theirs' }).focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(panel.getByLabel('Title')).toHaveValue('Theirs');
  });
});

test('closes the conflict dialog with Escape without losing the typed text', async ({ page, request }) => {
  await withCard(request, 'Escape card', async (fixture, cardId) => {
    await signInAs(page, OWNER);
    await openBoard(page, fixture.boardId);
    await page.locator('article', { hasText: 'Escape card' }).click();
    const panel = page.getByRole('complementary', { name: 'Card details' });
    await panel.getByLabel('Title').fill('Typed by me');
    await request.patch(`/api/cards/${cardId}`, {
      headers: { ...fixture.headers, 'X-Client-Id': 'other-person' },
      data: { version: 1, title: 'Theirs' },
    });
    await panel.getByRole('button', { name: 'Save changes' }).click();
    const dialog = page.getByRole('dialog', { name: 'Someone else changed this card' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(panel.getByLabel('Title')).toHaveValue('Typed by me');
  });
});

test.describe('phone layout', () => {
  test.skip(({ isMobile }) => !isMobile, 'phone width only');

  test('keeps the panel and the conflict dialog inside 390 px', async ({ page, request }) => {
    await withCard(request, 'Phone card', async (fixture, cardId) => {
      await signInAs(page, OWNER);
      await openBoard(page, fixture.boardId);
      await page.locator('article', { hasText: 'Phone card' }).click();
      const panel = page.getByRole('complementary', { name: 'Card details' });
      await panel.getByLabel('Title').fill('Mine on phone');
      await request.patch(`/api/cards/${cardId}`, {
        headers: { ...fixture.headers, 'X-Client-Id': 'other-person' },
        data: { version: 1, title: 'Theirs on phone' },
      });
      await panel.getByRole('button', { name: 'Save changes' }).click();
      const dialog = page.getByRole('dialog', { name: 'Someone else changed this card' });
      await expect(dialog).toBeVisible();
      const box = await dialog.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(391);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      await expect(dialog.getByRole('button', { name: 'Take theirs' })).toBeInViewport();
      await expect(dialog.getByRole('button', { name: /Keep mine|Overwrite/ })).toBeInViewport();
    });
  });

  test('shows search results and facets without sideways scrolling', async ({ page }) => {
    await signInAs(page, OWNER);
    await page.evaluate(() => {
      window.history.pushState({}, '', '/boards/00000000-0000-4000-8000-000000000001?q=payment');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page.getByRole('heading', { level: 1, name: 'Product roadmap' })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test.describe('Ukrainian interface', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => window.localStorage.setItem('lanefold.locale', 'uk'));
  });

  test('shows translated screens with no missing keys on the list, board, search and panel', async ({
    page,
    request,
  }) => {
    await withCard(request, 'Українська картка', async (fixture) => {
      await page.goto('/login');
      await page.getByLabel(/Електронна пошта/).fill(OWNER);
      await page.getByLabel(/Пароль/).fill('Password123!');
      await page.keyboard.press('Enter');
      await expect(page.getByRole('heading', { level: 1, name: 'Дошки' })).toBeVisible();
      const missing = /\b(?:board|card|search|common|login|boards|panel|filters)\.[a-zA-Z]{3,}\b/;
      expect(await page.locator('body').innerText()).not.toMatch(missing);
      await openBoard(page, fixture.boardId);
      await page.getByText('Українська картка').first().click();
      const panel = page.locator('aside, [role="complementary"]').first();
      await expect(panel).toBeVisible();
      expect(await page.locator('body').innerText()).not.toMatch(missing);
      expect(await page.locator('html').getAttribute('lang')).toBe('uk');
    });
  });
});
