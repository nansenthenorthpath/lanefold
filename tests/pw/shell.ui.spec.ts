import { expect, test, type Page } from '@playwright/test';

const EMAIL = 'olivia.bennett@lanefold.test';
const PASSWORD = 'Password123!';

async function signIn(page: Page) {
  await page.goto('/login');
  await page.getByLabel(/E-mail|Електронна пошта/).fill(EMAIL);
  await page.getByLabel(/Password|Пароль/).fill(PASSWORD);
  await page.getByRole('button', { name: /Sign in|Увійти/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: /Boards|Дошки/ })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!window.localStorage.getItem('lanefold.locale')) window.localStorage.setItem('lanefold.locale', 'en');
  });
});

test('redirects an anonymous visitor to the login page and back after signing in', async ({ page }) => {
  await page.goto('/boards/00000000-0000-4000-8000-000000000001');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('E-mail').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/boards\/00000000-0000-4000-8000-000000000001$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Product roadmap' })).toBeVisible();
});

test('shows validation and a wrong-password message', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Enter your e-mail')).toBeVisible();
  await page.getByLabel('E-mail').fill(EMAIL);
  await page.getByLabel('Password').fill('wrong-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('The e-mail or password is not correct.');
  await page.screenshot({ path: `test-results/login-error-${test.info().project.name}.png` });
});

test('lists the seeded boards and opens a board with WIP usage', async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole('main').getByRole('link', { name: /Product roadmap/ })).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: /Mobile release/ })).toBeVisible();
  await page.screenshot({ path: `test-results/boards-${test.info().project.name}.png` });
  await page
    .getByRole('main')
    .getByRole('link', { name: /Product roadmap/ })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Product roadmap' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'In progress' })).toContainText(/\d+ \/ 6/);
  await page.screenshot({ path: `test-results/board-${test.info().project.name}.png` });
});

test('shows the 404 page for an unknown address', async ({ page }) => {
  await signIn(page);
  await page.evaluate(() => {
    window.history.pushState({}, '', '/nowhere');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await page.screenshot({ path: `test-results/not-found-${test.info().project.name}.png` });
});

test('switches the language and the theme in settings and remembers both after a reload', async ({ page }) => {
  await signIn(page);
  await page.evaluate(() => {
    window.history.pushState({}, '', '/settings');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await page.getByRole('main').getByLabel('Language').selectOption('uk');
  await expect(page.getByRole('heading', { level: 1, name: 'Налаштування' })).toBeVisible();
  await page.getByRole('radio', { name: 'Темна' }).first().click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Налаштування' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('signs out from the account menu and lands on the sign-in page', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the account menu lives in the drawer on a phone');
  await signIn(page);
  await page.getByRole('button', { name: /Account:/ }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Sign in to Lanefold' })).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/login$/);
});

test('creates a board from the dialog', async ({ page, request }) => {
  await signIn(page);
  const name = `Playwright board ${Date.now()}`;
  await page.getByRole('button', { name: 'New board' }).first().click();
  await page.getByLabel('Board name').fill(name);
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(page.getByRole('region', { name: 'To do' })).toBeVisible();

  const boardId = page.url().split('/').pop();
  const login = await request.post('/api/auth/login', { data: { email: EMAIL, password: PASSWORD } });
  const { accessToken } = (await login.json()) as { accessToken: string };
  await request.delete(`/api/boards/${boardId}`, { headers: { Authorization: `Bearer ${accessToken}` } });
});

test('has no horizontal overflow on the boards page', async ({ page }) => {
  await signIn(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
