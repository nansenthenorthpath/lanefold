import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { addCards, createFixture, OWNER, openBoard, signInAs, type Fixture } from './support/api';

const phone = (page: Page) => (page.viewportSize()?.width ?? 1440) <= 760;

async function setLocale(page: Page, locale: 'uk' | 'en') {
  await page.addInitScript((value) => window.localStorage.setItem('lanefold.locale', value), locale);
}

const ROUTES: { path: string; title: RegExp; uk: RegExp }[] = [
  { path: '/', title: /^Boards · Lanefold$/, uk: /^Дошки · Lanefold$/ },
  { path: '/my-work', title: /^My work · Lanefold$/, uk: /^Моя робота · Lanefold$/ },
  { path: '/inbox', title: /^Inbox · Lanefold$/, uk: /^Вхідні · Lanefold$/ },
  { path: '/settings', title: /^Settings · Lanefold$/, uk: /^Налаштування · Lanefold$/ },
];

async function go(page: Page, path: string) {
  await page.evaluate((target) => {
    window.history.pushState({}, '', target);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}

test.describe('design system and navigation', () => {
  test.beforeEach(async ({ page }) => {
    await setLocale(page, 'en');
    await signInAs(page, OWNER);
  });

  test('no screen opens with a page-sized title: the h1 is for screen readers only', async ({ page }) => {
    for (const route of ROUTES) {
      await go(page, route.path);
      await expect(page).toHaveTitle(route.title);
      const heading = page.locator('main h1');
      await expect(heading).toHaveCount(1);
      const box = await heading.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        return { width: rect.width, height: rect.height };
      });
      expect(box.width).toBeLessThanOrEqual(1);
      expect(box.height).toBeLessThanOrEqual(1);
    }
  });

  test('document titles follow the language', async ({ page }) => {
    await setLocale(page, 'uk');
    await page.reload();
    for (const route of ROUTES) {
      await go(page, route.path);
      await expect(page).toHaveTitle(route.uk);
    }
  });

  test('one navigation definition drives the sidebar and the tab bar', async ({ page }) => {
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    await expect(nav).toBeVisible();
    const labels = await nav.getByRole('link').or(nav.getByRole('button')).allInnerTexts();
    const wanted = ['Boards', 'My work', 'Inbox', 'Search'];
    for (const label of wanted) expect(labels.join('|')).toContain(label);
    if (phone(page)) {
      await expect(nav.getByRole('button', { name: 'Menu' })).toBeVisible();
      await expect(nav.getByRole('link', { name: /Boards/ })).toHaveAttribute('aria-current', 'page');
    } else {
      await expect(nav.getByRole('link', { name: /^Boards/ })).toHaveAttribute('aria-current', 'page');
      await go(page, '/my-work');
      await expect(nav.getByRole('link', { name: /^My work/ })).toHaveAttribute('aria-current', 'page');
    }
  });

  test('the mobile menu opens the same board tree as the desktop sidebar', async ({ page }) => {
    test.skip(!phone(page), 'phone only');
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Menu' }).click();
    const drawer = page.getByRole('dialog', { name: 'Menu' });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('link', { name: /Product roadmap/ })).toBeVisible();
    await expect(drawer.getByRole('link', { name: 'Settings' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
  });

  test('keyboard: palette, sidebar toggle, go-to and the shortcut sheet', async ({ page }) => {
    test.skip(phone(page), 'desktop only');
    await page.keyboard.press('Control+k');
    const palette = page.getByRole('dialog', { name: 'Search and commands' });
    await expect(palette).toBeVisible();
    await page.keyboard.type('Mobile');
    await expect(palette.getByRole('option').first()).toContainText('Mobile');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/boards\//);
    await expect(palette).toBeHidden();

    const sidebar = page.getByRole('complementary', { name: 'Sidebar' });
    const before = (await sidebar.boundingBox())?.width ?? 0;
    await page.keyboard.press('[');
    await expect.poll(async () => (await sidebar.boundingBox())?.width ?? 0).toBeLessThan(before - 100);
    await page.keyboard.press('[');
    await expect.poll(async () => (await sidebar.boundingBox())?.width ?? 0).toBeGreaterThan(200);

    await page.keyboard.press('Control+3');
    await expect(page).toHaveURL(/\/inbox$/);
    await page.keyboard.press('?');
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  });

  test('glass stays on the floating layer and within the surface budget', async ({ page }) => {
    const limit = phone(page) ? 3 : 4;
    await page
      .getByRole('link', { name: /Mobile release/ })
      .first()
      .click()
      .catch(async () => {
        await go(page, '/boards/00000000-0000-4000-8000-000000000002');
      });
    await expect(page.locator('.toolbar-capsule')).toBeVisible();
    const visibleGlass = () => page.locator('.glass:visible').count();
    expect(await visibleGlass()).toBeLessThanOrEqual(limit);
    expect(await page.locator('.ct .glass, .column .glass, .panel__scroll .glass').count()).toBe(0);
    if (!phone(page)) {
      await page.keyboard.press('Control+k');
      await expect(page.getByRole('dialog', { name: 'Search and commands' })).toBeVisible();
      expect(await visibleGlass()).toBeLessThanOrEqual(limit);
    }
  });

  test('solid surfaces replace the blur for the Solid setting and for higher contrast', async ({ page }) => {
    const blur = () =>
      page
        .locator('.glass')
        .first()
        .evaluate((node) => getComputedStyle(node).backdropFilter);
    expect(await blur()).toContain('blur');
    await page.evaluate(() => {
      window.localStorage.setItem('lanefold.surface', 'solid');
    });
    await page.reload();
    expect(await blur()).toBe('none');
    await page.evaluate(() => window.localStorage.removeItem('lanefold.surface'));
    await page.reload();
    expect(await blur()).toContain('blur');
    await page.emulateMedia({ contrast: 'more' });
    expect(await blur()).toBe('none');
  });

  test('reduced motion switches animation and transitions off', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const seconds = await page
      .locator('.glass')
      .first()
      .evaluate((node) => getComputedStyle(node).transitionDuration);
    expect(parseFloat(seconds)).toBeLessThan(0.01);
  });

  test('no placeholder copy anywhere on the main screens', async ({ page }) => {
    const banned = /lorem|placeholder text|example\.com|\bItem \d\b|John Doe|\bAcme\b|coming soon|\bTODO\b|Title here/i;
    for (const route of ROUTES) {
      await go(page, route.path);
      await page.waitForTimeout(400);
      expect(await page.locator('body').innerText()).not.toMatch(banned);
    }
  });

  test('the Ukrainian interface has no leftover English labels in the navigation', async ({ page }) => {
    await setLocale(page, 'uk');
    await page.reload();
    const nav = page.getByRole('navigation', { name: 'Головна навігація' });
    const text = (await nav.allInnerTexts()).join(' ');
    for (const word of ['Дошки', 'Моя робота', 'Вхідні', 'Пошук']) expect(text).toContain(word);
    for (const word of ['Boards', 'My work', 'Inbox', 'Search']) expect(text).not.toContain(word);
  });
});

test.describe('accessibility', () => {
  for (const theme of ['light', 'dark'] as const) {
    for (const locale of ['en', 'uk'] as const) {
      test(`axe finds no serious issues in ${theme} / ${locale}`, async ({ page }) => {
        await setLocale(page, locale);
        await page.addInitScript((value) => window.localStorage.setItem('lanefold.theme', value), theme);
        await signInAs(page, OWNER);
        for (const path of ['/', '/my-work', '/inbox', '/settings', '/boards/00000000-0000-4000-8000-000000000002']) {
          await go(page, path);
          await page.waitForTimeout(600);
          const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
          const serious = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical');
          expect(serious.map((item) => `${path}: ${item.id} ${item.nodes[0]?.target.join(' ')}`)).toEqual([]);
        }
      });
    }
  }
});

test.describe('capture and forgiveness', () => {
  let fixture: Fixture;
  test.beforeEach(async ({ page, request }) => {
    await setLocale(page, 'en');
    fixture = await createFixture(request, [{ name: 'Todo' }, { name: 'Doing' }]);
    await signInAs(page, OWNER);
  });
  test.afterEach(async () => fixture.cleanup());

  test('quick add keeps the field open and creates one card per pasted line', async ({ page }) => {
    await openBoard(page, fixture.boardId);
    const todo = page.getByRole('region', { name: 'Todo' });
    await todo.getByRole('button', { name: 'Add card' }).click();
    const field = todo.getByRole('textbox', { name: 'Card title' });
    await field.fill('First card');
    await field.press('Enter');
    await expect(todo.getByRole('button', { name: /First card/ })).toBeVisible();
    await expect(field).toBeFocused();
    await field.evaluate((node) => {
      const data = new DataTransfer();
      data.setData('text', 'Second card\nThird card\n\nFourth card');
      node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
    for (const title of ['Second card', 'Third card', 'Fourth card'])
      await expect(todo.getByRole('button', { name: new RegExp(title) })).toBeVisible();
  });

  test('a move can be undone from the toast and with Z', async ({ page, request }) => {
    const [cardId] = await addCards(request, fixture, fixture.columns[0]?.id as string, ['Ship the release notes']);
    await openBoard(page, fixture.boardId);
    const card = page.getByRole('button', { name: /Ship the release notes/ });
    await card.focus();
    await page.keyboard.press('Space');
    await page.waitForTimeout(150);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(150);
    await page.keyboard.press('Space');
    const toast = page.getByRole('status').filter({ hasText: 'moved to Doing' });
    await expect(toast).toBeVisible();
    await expect
      .poll(
        async () =>
          (
            (await (await request.get(`/api/cards/${cardId}`, { headers: fixture.headers })).json()) as {
              columnId: string;
            }
          ).columnId,
      )
      .toBe(fixture.columns[1]?.id);
    await page.keyboard.press('z');
    await expect
      .poll(
        async () =>
          (
            (await (await request.get(`/api/cards/${cardId}`, { headers: fixture.headers })).json()) as {
              columnId: string;
            }
          ).columnId,
      )
      .toBe(fixture.columns[0]?.id);
  });
});
