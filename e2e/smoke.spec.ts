import { expect, test } from '@playwright/test';

test('the page renders without errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');

  await expect(page).toHaveTitle('Relax');
  await expect(page.locator('canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Color settings' }).click();
  await expect(page.getByRole('textbox', { name: 'Color 1: color code' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the third-party license is published', async ({ request }) => {
  const response = await request.get('/third-party-licenses.txt');

  expect(response.ok()).toBe(true);
  expect(await response.text()).toContain('Copyright (c) 2026 David Haz');
});
