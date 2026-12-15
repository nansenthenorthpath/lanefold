import { expect, test } from '@playwright/test';
import { openBoard, OWNER, signInAs } from './support/api';

const ROADMAP = '00000000-0000-4000-8000-000000000001';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!window.localStorage.getItem('lanefold.locale')) window.localStorage.setItem('lanefold.locale', 'en');
  });
});

async function openRoadmap(page: import('@playwright/test').Page, search = '') {
  await signInAs(page, OWNER);
  await page.evaluate(
    ({ id, query }) => {
      window.history.pushState({}, '', `/boards/${id}${query}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    },
    { id: ROADMAP, query: search },
  );
  await expect(page.getByRole('heading', { level: 1, name: 'Product roadmap' })).toBeVisible();
}

async function searchBox(page: import('@playwright/test').Page, name?: string) {
  const box = name ? page.getByRole('searchbox', { name }) : page.getByRole('searchbox');
  if (!(await box.isVisible())) await page.getByRole('button', { name: /Filters/ }).click();
  return box;
}

async function openFilters(page: import('@playwright/test').Page) {
  const panel = page.getByRole('group', { name: 'Priority' });
  if (!(await panel.isVisible())) await page.getByRole('button', { name: /Filters/ }).click();
}

const totalOf = async (page: import('@playwright/test').Page) => {
  const text = await page.locator('.results__total').innerText();
  return Number(text.replace(/\D/g, ''));
};

test('finds cards by a word form, highlights the match and keeps the state in the address', async ({ page }) => {
  await openRoadmap(page);
  await (await searchBox(page, 'Search cards by title and description')).fill('платіжка');
  await expect(page).toHaveURL(/q=%D0%BF%D0%BB%D0%B0%D1%82%D1%96%D0%B6%D0%BA%D0%B0/);
  await expect(page.locator('.results__total')).toBeVisible();
  expect(await totalOf(page)).toBeGreaterThan(0);
  await expect(page.locator('.result mark').first()).toBeVisible();
  await page.screenshot({ path: `test-results/search-list-${test.info().project.name}.png` });

  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(page).not.toHaveURL(/q=/);
  await expect(page.getByRole('region', { name: 'Backlog' })).toBeVisible();
});

test('restores the search and filters from a shared address', async ({ page }) => {
  await openRoadmap(page, '?q=payment&priority=HIGH,URGENT');
  await expect(await searchBox(page)).toHaveValue('payment');
  await expect(page.locator('.results__total')).toBeVisible();
  await openFilters(page);
  await expect(page.getByRole('checkbox', { name: /^High/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /^Urgent/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /^Low/ })).not.toBeChecked();
});

test('counts every group without its own filter and narrows the results', async ({ page }) => {
  await openRoadmap(page);
  await openFilters(page);
  const priority = page.getByRole('group', { name: 'Priority' });
  const urgentLabel = priority.getByText('Urgent', { exact: true });
  await expect(urgentLabel).toBeVisible();
  const countOf = async (name: string) =>
    Number(
      (await priority.locator('label', { hasText: name }).locator('.facet__count').innerText()).replace(/\D/g, ''),
    );

  await expect.poll(() => countOf('Urgent')).toBeGreaterThan(0);
  const urgentBefore = await countOf('Urgent');
  const highBefore = await countOf('High');

  await priority.getByRole('checkbox', { name: /^High/ }).click();
  await expect(page).toHaveURL(/priority=HIGH/);
  await expect.poll(() => totalOf(page)).toBe(highBefore);
  await expect.poll(() => countOf('Urgent')).toBe(urgentBefore);

  await priority.getByRole('checkbox', { name: /^Urgent/ }).click();
  await expect.poll(() => totalOf(page)).toBe(highBefore + urgentBefore);
  await page.screenshot({ path: `test-results/search-facets-${test.info().project.name}.png` });

  await page.getByRole('button', { name: 'Clear all filters' }).click();
  await expect(page).not.toHaveURL(/priority=/);
});

test('shows an empty state and a way out when nothing matches', async ({ page }) => {
  await openRoadmap(page);
  await (await searchBox(page)).fill('qqqzzzxxxwww');
  await expect(page.getByRole('heading', { name: 'No cards found' })).toBeVisible();
  await page.locator('section').getByRole('button', { name: 'Clear all filters' }).click();
  await expect(page.getByRole('region', { name: 'Backlog' })).toBeVisible();
});

test('scrolls through all cards of the big board in list mode', async ({ page }) => {
  test.setTimeout(90_000);
  await openRoadmap(page, '?view=list');
  await expect(page.locator('.results__total')).toBeVisible();
  const total = await totalOf(page);
  expect(total).toBeGreaterThan(40_000);

  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/cards/search')) requests.push(request.url());
  });
  const scroller = page.locator('.results');
  const before = await page.locator('.result').count();
  expect(before).toBeLessThan(40);
  for (let step = 0; step < 25; step += 1) {
    await scroller.evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
    await page.waitForTimeout(150);
  }
  expect(requests.length).toBeGreaterThanOrEqual(10);
  expect(await page.locator('.result').count()).toBeLessThan(40);
  const top = await scroller.evaluate((element) => element.scrollTop);
  expect(top).toBeGreaterThan(40_000);
});

test('has no horizontal overflow with the filters open', async ({ page }) => {
  await openRoadmap(page, '?q=payment');
  await page.getByRole('button', { name: /Filters/ }).click();
  await expect(page.getByRole('group', { name: 'Priority' })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  void openBoard;
});
