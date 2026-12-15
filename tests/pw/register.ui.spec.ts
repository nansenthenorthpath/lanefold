import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const MAILPIT = process.env.PW_MAILPIT_URL ?? 'http://127.0.0.1:8025';
const PASSWORD = 'Correct-Horse-7';

interface MailpitList {
  messages: { ID: string }[];
}
interface MailpitMessage {
  Text: string;
}

async function verificationCode(page: Page, address: string): Promise<string> {
  let code = '';
  await expect
    .poll(
      async () => {
        const list = (await (
          await page.request.get(`${MAILPIT}/api/v1/search`, { params: { query: `to:${address}` } })
        ).json()) as MailpitList;
        const id = list.messages[0]?.ID;
        if (!id) return '';
        const message = (await (await page.request.get(`${MAILPIT}/api/v1/message/${id}`)).json()) as MailpitMessage;
        code = /\b(\d{6})\b/.exec(message.Text)?.[1] ?? '';
        return code;
      },
      { message: `verification mail for ${address}`, timeout: 20_000 },
    )
    .not.toBe('');
  return code;
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!window.localStorage.getItem('lanefold.locale')) window.localStorage.setItem('lanefold.locale', 'en');
  });
});

test('registers, confirms the address from the mail, signs in and creates the first board', async ({ page }) => {
  const address = `pw-${test.info().project.name}-${Date.now().toString(36)}@lanefold.test`;

  await page.goto('/login');
  await page.getByRole('link', { name: 'Create an account' }).click();
  await expect(page).toHaveURL(/\/register$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Create your Lanefold account' })).toBeVisible();

  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Enter your name')).toBeVisible();
  await page.getByLabel('Name').fill('Nadia Kovalenko');
  await page.getByLabel('E-mail').fill(address);
  await page.getByLabel('Password', { exact: true }).fill('short');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Use at least 10 characters')).toBeVisible();

  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await expect(page.getByText('A digit').locator('xpath=ancestor::li')).toHaveClass(/is-met/);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/verify-email$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Enter your code' })).toBeVisible();
  await expect(page.getByRole('button', { name: /New code in \d+ s/ })).toBeDisabled();

  const card = page.getByRole('complementary').filter({ hasText: 'TESTING ONLY EMAIL CODE' });
  await expect(card.getByRole('heading', { name: 'TESTING ONLY EMAIL CODE' })).toBeVisible();
  const shown = (await card.locator('output').innerText()).trim();
  const mailed = await verificationCode(page, address);
  expect(shown).toBe(mailed);
  await page.screenshot({ path: `test-results/register-code-${test.info().project.name}.png` });

  await page.getByLabel('6 digit code').fill(mailed === '000000' ? '000001' : '000000');
  await page.getByRole('button', { name: 'Confirm e-mail' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'This code is not right' })).toBeVisible();

  await page.goto('/login');
  await page.getByLabel('E-mail').fill(address);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('.auth__notice')).toContainText('is not confirmed yet');
  await page.getByRole('button', { name: 'Enter the code' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Enter your code' })).toBeVisible();
  await page.getByLabel('6 digit code').fill(mailed);
  await page.getByRole('button', { name: 'Confirm e-mail' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'E-mail confirmed' })).toBeVisible();

  await page.getByRole('link', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in to Lanefold' })).toBeVisible();
  await page.getByRole('textbox', { name: 'E-mail' }).fill(address);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Boards' })).toBeVisible();

  await expect(page.getByRole('heading', { name: 'Create your first board' })).toBeVisible();
  await page.getByRole('radio', { name: /Bug triage/ }).check();
  await page.getByLabel('Board name').fill('Release bugs');
  await page.getByRole('button', { name: 'Create board' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Release bugs' })).toBeVisible();
  await expect(page.getByText('Investigating').first()).toBeVisible();
});

test('registration page keeps the language switch and passes the accessibility scan in both themes', async ({
  page,
}) => {
  await page.goto('/register');
  await page.getByRole('radio', { name: 'UK' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Створіть обліковий запис Lanefold' })).toBeVisible();
  await page.getByRole('radio', { name: 'EN' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Create your Lanefold account' })).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((value) => window.localStorage.setItem('lanefold.theme', value), theme);
    await page.reload();
    await page.waitForTimeout(600);
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).exclude('.auth__preview').analyze();
    expect(
      results.violations.map((item) => `${item.id} ${item.nodes[0]?.target.join(' ')}`),
      theme,
    ).toEqual([]);
  }
});

test('the code screen asks for the address when it is opened directly, and the demo notice is shown', async ({
  page,
}) => {
  await page.goto('/verify-email');
  await expect(page.getByLabel('E-mail')).toBeVisible();
  await page.getByLabel('E-mail').fill('someone@lanefold.test');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByLabel('6 digit code')).toBeVisible();
  await expect(page.getByText('Demo mode: verification codes are shown on screen.')).toBeVisible();
  await expect(page.getByText('TESTING ONLY EMAIL CODE')).toHaveCount(0);
});
