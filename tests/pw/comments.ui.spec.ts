import { expect, test } from '@playwright/test';
import { addCards, createFixture, openBoard, OWNER, signInAs, token, VIEWER } from './support/api';

const EDITOR = 'daniel.carter@lanefold.test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!window.localStorage.getItem('lanefold.locale')) window.localStorage.setItem('lanefold.locale', 'en');
  });
});

async function setup(request: import('@playwright/test').APIRequestContext, titles = ['Talk about me']) {
  const fixture = await createFixture(request, [{ name: 'Todo' }], { viewer: true });
  await request.post(`/api/boards/${fixture.boardId}/members`, {
    headers: fixture.headers,
    data: { email: EDITOR, role: 'EDITOR' },
  });
  const ids = await addCards(request, fixture, fixture.columns[0]!.id, titles);
  return { fixture, ids };
}

async function openComments(page: import('@playwright/test').Page, boardId: string, title: string) {
  await openBoard(page, boardId);
  await page.locator('article', { hasText: title }).click();
  const panel = page.getByRole('complementary', { name: 'Card details' });
  await panel.getByRole('tab', { name: 'Comments' }).click();
  return panel;
}

test('posts a comment with a mention picked from the member list and shows it as a mention', async ({
  page,
  request,
}) => {
  const { fixture, ids } = await setup(request);
  try {
    await signInAs(page, OWNER);
    const panel = await openComments(page, fixture.boardId, 'Talk about me');
    const box = panel.getByLabel('Write a comment');
    await box.fill('Please review, @Dan');
    await expect(panel.getByRole('option', { name: '@Daniel Carter' })).toBeVisible();
    await expect(panel.getByRole('option', { name: '@Sofia Moroz' })).toHaveCount(0);
    await page.screenshot({ path: `test-results/comments-autocomplete-${test.info().project.name}.png` });
    await box.press('Enter');
    await expect(box).toHaveValue('Please review, @Daniel Carter ');
    await panel.getByRole('button', { name: 'Post comment' }).click();
    await expect(panel.locator('.comment__body .mention')).toHaveText('@Daniel Carter');
    await expect(panel.getByLabel('Write a comment')).toHaveValue('');

    const list = (await (await request.get(`/api/cards/${ids[0]}/comments`, { headers: fixture.headers })).json()) as {
      items: { body: string; mentions: string[] }[];
    };
    expect(list.items[0]?.body).toMatch(/^Please review, <@[0-9a-f-]{36}>$/);
    expect(list.items[0]?.mentions).toHaveLength(1);
  } finally {
    await fixture.cleanup();
  }
});

test('renders markup in a comment as plain text', async ({ page, request }) => {
  const { fixture } = await setup(request);
  try {
    await signInAs(page, OWNER);
    const panel = await openComments(page, fixture.boardId, 'Talk about me');
    await panel.getByLabel('Write a comment').fill('<img src=x onerror="window.__pwned=1"> <b>bold</b>');
    await panel.getByRole('button', { name: 'Post comment' }).click();
    await expect(panel.locator('.comment__body')).toContainText('<img src=x onerror="window.__pwned=1"> <b>bold</b>');
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
    await expect(panel.locator('.comment__body img, .comment__body b')).toHaveCount(0);
  } finally {
    await fixture.cleanup();
  }
});

test('edits a comment inside the window and stops offering it after 15 minutes', async ({ page, request }) => {
  await page.clock.install();
  const { fixture } = await setup(request);
  try {
    await signInAs(page, OWNER);
    const panel = await openComments(page, fixture.boardId, 'Talk about me');
    await panel.getByLabel('Write a comment').fill('first draft');
    await panel.getByRole('button', { name: 'Post comment' }).click();
    await expect(panel.getByText('first draft')).toBeVisible();

    await panel.getByRole('button', { name: 'Edit comment' }).click();
    await panel.getByLabel('Write a comment').first().fill('second draft');
    await panel.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(panel.getByText('second draft')).toBeVisible();
    await expect(panel.getByText('edited')).toBeVisible();

    await page.clock.fastForward('20:00');
    await expect(panel.getByRole('button', { name: 'Edit comment' })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Delete comment' })).toBeVisible();
    await panel.getByRole('button', { name: 'Delete comment' }).click();
    await expect(panel.getByText('second draft')).toHaveCount(0);
  } finally {
    await fixture.cleanup();
  }
});

test('shows a comment written by someone else without a reload', async ({ page, request, isMobile }) => {
  test.skip(isMobile, 'live check runs on desktop');
  const { fixture, ids } = await setup(request);
  try {
    await signInAs(page, OWNER);
    const panel = await openComments(page, fixture.boardId, 'Talk about me');
    await expect(panel.getByText('No comments yet.')).toBeVisible();
    const editorToken = await token(request, EDITOR);
    await request.post(`/api/cards/${ids[0]}/comments`, {
      headers: { Authorization: `Bearer ${editorToken}`, 'X-Client-Id': 'daniel' },
      data: { body: 'Hello from Daniel' },
    });
    await expect(panel.getByText('Hello from Daniel')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Edit comment' })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Delete comment' })).toBeVisible();
  } finally {
    await fixture.cleanup();
  }
});

test('lets a viewer read comments but not write them', async ({ page, request }) => {
  const { fixture, ids } = await setup(request);
  await request.post(`/api/cards/${ids[0]}/comments`, { headers: fixture.headers, data: { body: 'Owner note' } });
  try {
    await signInAs(page, VIEWER);
    const panel = await openComments(page, fixture.boardId, 'Talk about me');
    await expect(panel.getByText('Owner note')).toBeVisible();
    await expect(panel.getByLabel('Write a comment')).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Delete comment' })).toHaveCount(0);
  } finally {
    await fixture.cleanup();
  }
});

test('does not let an editor delete a comment written by someone else', async ({ page, request }) => {
  const { fixture, ids } = await setup(request);
  await request.post(`/api/cards/${ids[0]}/comments`, { headers: fixture.headers, data: { body: 'Owner note' } });
  try {
    await signInAs(page, EDITOR);
    const panel = await openComments(page, fixture.boardId, 'Talk about me');
    await expect(panel.getByText('Owner note')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Delete comment' })).toHaveCount(0);
    await expect(panel.getByLabel('Write a comment')).toBeVisible();
  } finally {
    await fixture.cleanup();
  }
});
