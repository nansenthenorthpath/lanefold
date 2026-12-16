import { expect, test } from '@playwright/test';

const EMAIL = 'olivia.bennett@lanefold.test';
const PASSWORD = 'Password123!';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('lanefold.locale', 'en'));
});

test('signs in with the keyboard only and keeps a sensible focus order', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('E-mail').focus();
  await page.keyboard.type(EMAIL);
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Password')).toBeFocused();
  await page.keyboard.type(PASSWORD);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: /Boards/ })).toBeVisible();
});

test('submits the login form with Enter from the password field', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: /Boards/ })).toBeVisible();
});

test('opens a board from the list with the keyboard', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.keyboard.press('Enter');
  const link = page.locator('a.bt__link', { hasText: 'Product roadmap' });
  await expect(link).toBeVisible();
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Product roadmap' })).toBeVisible();
});

test('shows an error state instead of a blank page when the board list cannot load', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.route('**/api/boards', (route) => (route.request().method() === 'GET' ? route.abort() : route.fallback()));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('body')).not.toBeEmpty();
});

test('returns to the login page when the session is rejected by the server', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: /Boards/ })).toBeVisible();
  await page.route('**/api/boards', (route) =>
    route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({ code: 'UNAUTHORIZED', message: 'Expired' }),
    }),
  );
  await page.reload();
  await expect(page).toHaveURL(/\/login/);
});
