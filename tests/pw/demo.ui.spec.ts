import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('lanefold.locale', 'en'));
});

test('offers the demo accounts on the login page and signs in with one click', async ({ page }) => {
  await page.goto('/login');
  const demo = page.getByRole('region', { name: 'Try the demo' });
  await expect(demo).toBeVisible();
  await demo.getByRole('button', { name: /Olivia Bennett/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Boards' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: /Product roadmap/ })).toBeVisible();
});

test('signs in the read-only demo viewer', async ({ page, request }) => {
  await page.goto('/login');
  await page
    .getByRole('region', { name: 'Try the demo' })
    .getByRole('button', { name: /Sophia Morgan/ })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Boards' })).toBeVisible();
  const demo = (await (await request.get('/api/demo')).json()) as { accounts: { role: string }[] };
  expect(demo.accounts.map((account) => account.role)).toContain('VIEWER');
});

test('fits the viewport with the demo section, with every button reachable', async ({ page }) => {
  await page.goto('/login');
  const demo = page.getByRole('region', { name: 'Try the demo' });
  await expect(demo).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  for (const button of await demo.getByRole('button').all()) {
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeInViewport();
    const box = await button.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
  await page.getByRole('button', { name: 'Sign in' }).scrollIntoViewIfNeeded();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeInViewport();
});
