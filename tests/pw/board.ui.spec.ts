import { expect, test } from '@playwright/test';
import { addCards, createFixture, dragTo, openBoard, OWNER, signInAs, VIEWER } from './support/api';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!window.localStorage.getItem('lanefold.locale')) window.localStorage.setItem('lanefold.locale', 'en');
  });
});

test.describe('board interactions', () => {
  test.skip(({ isMobile }) => isMobile, 'drag and drop is covered on the desktop viewport');

  test('moves a card to another column and keeps it after a reload', async ({ page, request }) => {
    const fixture = await createFixture(request, [{ name: 'Todo' }, { name: 'Doing' }]);
    await addCards(request, fixture, fixture.columns[0]!.id, ['Alpha', 'Beta']);
    await addCards(request, fixture, fixture.columns[1]!.id, ['Gamma']);
    try {
      await signInAs(page, OWNER);
      await openBoard(page, fixture.boardId);
      const doing = page.getByRole('region', { name: 'Doing' });
      await expect(doing.locator('article')).toHaveCount(1);
      const target = await doing.locator('article').first().boundingBox();
      await dragTo(page, page.locator('article', { hasText: 'Alpha' }), {
        x: target!.x + target!.width / 2,
        y: target!.y + target!.height + 20,
      });
      await expect(doing.locator('article')).toHaveCount(2);
      await expect(doing.locator('article').nth(1)).toContainText('Alpha');
      await expect(page.getByRole('region', { name: 'Todo' }).locator('article')).toHaveCount(1);
      await expect(doing.getByText('2', { exact: true })).toBeVisible();

      await expect
        .poll(async () => {
          const cards = (await (
            await request.get(`/api/columns/${fixture.columns[1]!.id}/cards`, { headers: fixture.headers })
          ).json()) as { items: { title: string }[] };
          return cards.items.map((card) => card.title);
        })
        .toEqual(['Gamma', 'Alpha']);
      await page.screenshot({ path: `test-results/board-dnd-${test.info().project.name}.png` });
    } finally {
      await fixture.cleanup();
    }
  });

  test('reorders cards inside a column', async ({ page, request }) => {
    const fixture = await createFixture(request, [{ name: 'Only' }]);
    await addCards(request, fixture, fixture.columns[0]!.id, ['One', 'Two', 'Three']);
    try {
      await signInAs(page, OWNER);
      await openBoard(page, fixture.boardId);
      const column = page.getByRole('region', { name: 'Only' });
      await expect(column.locator('article')).toHaveCount(3);
      const first = await column.locator('article').first().boundingBox();
      await dragTo(page, page.locator('article', { hasText: 'Three' }), {
        x: first!.x + first!.width / 2,
        y: first!.y + 4,
      });
      await expect(column.locator('article').first()).toContainText('Three');
      await expect
        .poll(async () => {
          const cards = (await (
            await request.get(`/api/columns/${fixture.columns[0]!.id}/cards`, { headers: fixture.headers })
          ).json()) as { items: { title: string }[] };
          return cards.items.map((card) => card.title);
        })
        .toEqual(['Three', 'One', 'Two']);
    } finally {
      await fixture.cleanup();
    }
  });

  test('blocks a drop into a full column and shows that while dragging', async ({ page, request }) => {
    const fixture = await createFixture(request, [{ name: 'Source' }, { name: 'Tiny', wipLimit: 1 }]);
    await addCards(request, fixture, fixture.columns[0]!.id, ['Mover']);
    await addCards(request, fixture, fixture.columns[1]!.id, ['Resident']);
    try {
      await signInAs(page, OWNER);
      await openBoard(page, fixture.boardId);
      const tiny = page.getByRole('region', { name: 'Tiny' });
      await expect(tiny.getByText('1 / 1')).toBeVisible();
      const mover = page.locator('article', { hasText: 'Mover' });
      const box = await mover.boundingBox();
      const target = await tiny.boundingBox();
      await page.mouse.move(box!.x + 40, box!.y + 40);
      await page.mouse.down();
      await page.mouse.move(box!.x + 60, box!.y + 60, { steps: 4 });
      await page.mouse.move(target!.x + target!.width / 2, target!.y + 200, { steps: 10 });
      await expect(tiny.getByText('Full', { exact: true })).toBeVisible();
      await page.screenshot({ path: `test-results/board-wip-blocked-${test.info().project.name}.png` });
      await page.mouse.up();
      await expect(page.getByRole('region', { name: 'Source' }).locator('article')).toHaveCount(1);
      await expect(tiny.locator('article')).toHaveCount(1);
    } finally {
      await fixture.cleanup();
    }
  });

  test('puts the card back and explains when the server refuses the move', async ({ page, request }) => {
    const fixture = await createFixture(request, [{ name: 'Left' }, { name: 'Right' }]);
    await addCards(request, fixture, fixture.columns[0]!.id, ['Rejected']);
    try {
      await signInAs(page, OWNER);
      await openBoard(page, fixture.boardId);
      await page.route('**/api/cards/*/move', (route) =>
        route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({ code: 'WIP_LIMIT_REACHED', message: 'full' }),
        }),
      );
      const right = await page.getByRole('region', { name: 'Right' }).boundingBox();
      await dragTo(page, page.locator('article', { hasText: 'Rejected' }), {
        x: right!.x + right!.width / 2,
        y: right!.y + 160,
      });
      await expect(page.getByRole('status').filter({ hasText: 'is full' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Left' }).locator('article')).toHaveCount(1);
      await expect(page.getByRole('region', { name: 'Right' }).locator('article')).toHaveCount(0);
      await expect(page.getByRole('region', { name: 'Left' }).getByText('1', { exact: true })).toBeVisible();
    } finally {
      await fixture.cleanup();
    }
  });

  test('reorders columns by dragging the grip', async ({ page, request }) => {
    const fixture = await createFixture(request, [{ name: 'First' }, { name: 'Second' }, { name: 'Third' }]);
    try {
      await signInAs(page, OWNER);
      await openBoard(page, fixture.boardId);
      const grip = page.getByRole('button', { name: /Drag to reorder the column First/ });
      const third = await page.getByRole('region', { name: 'Third' }).boundingBox();
      await dragTo(page, grip, { x: third!.x + third!.width - 20, y: third!.y + 30 });
      await expect(page.locator('.column__name')).toHaveText(['Second', 'Third', 'First']);
      await expect
        .poll(async () => {
          const detail = (await (
            await request.get(`/api/boards/${fixture.boardId}`, { headers: fixture.headers })
          ).json()) as { columns: { name: string }[] };
          return detail.columns.map((column) => column.name);
        })
        .toEqual(['Second', 'Third', 'First']);
    } finally {
      await fixture.cleanup();
    }
  });

  test('shows another member’s move without a reload and defers it while dragging', async ({
    page,
    request,
    browser,
  }) => {
    const fixture = await createFixture(request, [{ name: 'Todo' }, { name: 'Done' }], { viewer: true });
    const ids = await addCards(request, fixture, fixture.columns[0]!.id, ['Live card', 'Local card']);
    const other = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    try {
      await signInAs(page, OWNER);
      await openBoard(page, fixture.boardId);
      await expect(page.locator('article')).toHaveCount(2);

      await request.post(`/api/cards/${ids[0]}/move`, {
        headers: { ...fixture.headers, 'X-Client-Id': 'someone-else' },
        data: { columnId: fixture.columns[1]!.id },
      });
      await expect(page.getByRole('region', { name: 'Done' }).locator('article')).toHaveCount(1);
      await expect(page.getByRole('region', { name: 'Done' }).locator('article')).toContainText('Live card');

      const local = page.locator('article', { hasText: 'Local card' });
      const box = await local.boundingBox();
      await page.mouse.move(box!.x + 40, box!.y + 40);
      await page.mouse.down();
      await page.mouse.move(box!.x + 60, box!.y + 60, { steps: 4 });
      await request.post(`/api/boards/${fixture.boardId}/cards`, {
        headers: { ...fixture.headers, 'X-Client-Id': 'someone-else' },
        data: { title: 'Arrived mid-drag', columnId: fixture.columns[0]!.id },
      });
      await page.waitForTimeout(600);
      await expect(page.locator('article', { hasText: 'Arrived mid-drag' })).toHaveCount(0);
      await page.mouse.up();
      await expect(page.locator('article', { hasText: 'Arrived mid-drag' })).toHaveCount(1);
    } finally {
      await other.close();
      await fixture.cleanup();
    }
  });

  test('keeps a column of 2,000 cards fast by rendering only what is visible', async ({ page, request }) => {
    test.setTimeout(120_000);
    const fixture = await createFixture(request, [{ name: 'Huge' }]);
    try {
      const columnId = fixture.columns[0]!.id;
      for (let batch = 0; batch < 40; batch += 1) {
        await Promise.all(
          Array.from({ length: 50 }, (_, index) =>
            request.post(`/api/boards/${fixture.boardId}/cards`, {
              headers: fixture.headers,
              data: { title: `Bulk ${batch * 50 + index}`, columnId },
            }),
          ),
        );
      }
      await signInAs(page, OWNER);
      await openBoard(page, fixture.boardId);
      const column = page.getByRole('region', { name: 'Huge' });
      await expect(column.locator('article').first()).toBeVisible();
      expect(await column.locator('article').count()).toBeLessThan(60);
      await expect(column.getByText('2000', { exact: true })).toBeVisible();

      const body = column.locator('.column__body');
      const started = Date.now();
      const last = column.locator('article', { hasText: /Bulk 19\d\d/ }).first();
      for (let step = 0; step < 300 && !(await last.isVisible()); step += 1) {
        await body.evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
        await page.waitForTimeout(100);
      }
      await expect(last).toBeVisible();
      expect(await column.locator('article').count()).toBeLessThan(60);
      expect(Date.now() - started).toBeLessThan(20_000);
    } finally {
      await fixture.cleanup();
    }
  });
});

test.describe('roles and creation', () => {
  test('adds a card from the column footer', async ({ page, request }) => {
    const fixture = await createFixture(request, [{ name: 'Inbox' }]);
    try {
      await signInAs(page, OWNER);
      await openBoard(page, fixture.boardId);
      const column = page.getByRole('region', { name: 'Inbox' });
      await column.getByRole('button', { name: 'Add card' }).click();
      await column.getByLabel('Card title').fill('Written by hand');
      await column.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(column.locator('article', { hasText: 'Written by hand' })).toBeVisible();
    } finally {
      await fixture.cleanup();
    }
  });

  test('hides editing controls from a viewer', async ({ page, request }) => {
    const fixture = await createFixture(request, [{ name: 'Read only' }], { viewer: true });
    await addCards(request, fixture, fixture.columns[0]!.id, ['Look but do not touch']);
    try {
      await signInAs(page, VIEWER);
      await openBoard(page, fixture.boardId);
      await expect(page.locator('article', { hasText: 'Look but do not touch' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Add card' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Add column' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Drag to reorder/ })).toHaveCount(0);
    } finally {
      await fixture.cleanup();
    }
  });
});
