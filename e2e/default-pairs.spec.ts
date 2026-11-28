import { expect, test } from '@playwright/test';
import {
  HEADER,
  downloadCsv,
  expectPairCount,
  openPanel,
  openWithStorage,
  storedPairs,
} from './helpers';

const DEFAULT_ROWS = [
  '1,#de443b,#006bb4',
  '2,#10b981,#006bb4',
  '3,#eab308,#006bb4',
  '4,#06b6d4,#f43f5e',
  '5,#7c3aed,#eab308',
];

test.describe('on the first visit', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await openPanel(page);
  });

  test('offers five ready-made pairs', async ({ page }) => {
    await expectPairCount(page, 5);
    expect((await downloadCsv(page)).content).toBe(
      HEADER + DEFAULT_ROWS.map((row) => `${row}\r\n`).join(''),
    );
  });

  test('applies a ready-made pair', async ({ page }) => {
    await page.getByRole('button', { name: /^Apply pair 4/ }).click();

    await expect(page.getByRole('textbox', { name: 'Color 1: color code' })).toHaveValue('#06b6d4');
    await expect(page.getByRole('textbox', { name: 'Color 2: color code' })).toHaveValue('#f43f5e');
  });

  test('a removed pair makes room for a new one and stays removed', async ({ page }) => {
    await page.getByRole('button', { name: 'Remove pair 1' }).click();
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled();

    await page.reload();
    await openPanel(page);

    await expectPairCount(page, 4);
  });

  test('all removed pairs do not come back', async ({ page }) => {
    for (const row of DEFAULT_ROWS) {
      await page.getByRole('button', { name: 'Remove pair 1' }).click();
    }

    await page.reload();
    await openPanel(page);

    await expectPairCount(page, 0);
    expect(await storedPairs(page)).toEqual([]);
  });
});

test('pairs saved earlier are not replaced by the ready-made ones', async ({ page }) => {
  const saved = { color1: '#000000', color2: '#ffffff' };

  await openWithStorage(page, [saved]);

  await expectPairCount(page, 1);
  expect(await storedPairs(page)).toEqual([saved]);
});
