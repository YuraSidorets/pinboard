import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const port = Number(process.env.PW_PROD_PORT ?? 5182);

async function exercise(page: Page, url: string) {
  const errors: string[] = [];
  const requests: string[] = [];
  const failed: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => requests.push(r.url()));
  page.on('response', (r) => {
    if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`);
  });

  await page.goto(url);
  await expect(page.getByTestId('viewport')).toBeVisible();
  await expect(page.getByTestId('save-status')).toContainText('Saved on this device');
  await page.getByRole('button', { name: 'Show the demo' }).click();
  await expect(page.locator('[data-layer="notes"] [data-testid^="note-"]')).toHaveCount(5);
  await expect(page.locator('[data-testid^="note-"] img').first()).toBeVisible();
  await expect(page.locator('[data-testid^="string-hit-"]')).toHaveCount(4);
  // The dev-only store hook must not ship.
  expect(await page.evaluate(() => 'pinboardStore' in window || '__pinboardStore' in window)).toBe(false);

  await page.getByRole('button', { name: 'Add text card' }).click();
  await expect(page.locator('[data-layer="notes"] [data-testid^="note-"]')).toHaveCount(6);
  await page.mouse.move(700, 450);
  await page.mouse.wheel(0, -200);
  await page.getByRole('button', { name: 'Fit all cards' }).click();
  await expect(page.getByTestId('save-status')).toContainText('Saved on this device', { timeout: 10_000 });
  await page.reload();
  await expect(page.locator('[data-layer="notes"] [data-testid^="note-"]')).toHaveCount(6);

  const origin = `http://127.0.0.1:${port}`;
  const remote = requests.filter((u) => !u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:'));
  expect(remote).toEqual([]);
  expect(failed).toEqual([]);
  expect(errors).toEqual([]);
}

test('E15 production build works at a repository subpath', async ({ page }) => {
  await exercise(page, `http://127.0.0.1:${port}/pinboard/`);
});

test('E15 production build works at the root path', async ({ page }) => {
  await exercise(page, `http://127.0.0.1:${port}/`);
});
