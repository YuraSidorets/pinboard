import { expect, test } from '@playwright/test';

test('app boots, shows the board and has no console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto('./');
  await expect(page.getByTestId('viewport')).toBeVisible();
  expect(errors).toEqual([]);
});
