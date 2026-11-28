import { expect, test } from '@playwright/test';
import {
  HEADER,
  downloadCsv,
  expectPairCount,
  openPanel,
  openWithStorage,
  storedPairs,
  uploadCsv,
} from './helpers';

const SAVED = { color1: '#de443b', color2: '#006bb4' };
const csv = (...rows: string[]) => HEADER + rows.map((row) => `${row}\r\n`).join('');
const sevenRows = Array.from({ length: 7 }, (_, i) => `${i + 1},#10000${i},#006bb4`);

test.describe('with an empty list', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await openPanel(page);
  });

  test('loads pairs and keeps them after a reload', async ({ page }) => {
    await uploadCsv(page, csv('1,#10b981,#000000', '2,#ABC,#006bb4'));

    await expect(page.getByText('Loaded 2 pairs')).toBeVisible();
    await expectPairCount(page, 2);
    await page.reload();
    await openPanel(page);
    await expectPairCount(page, 2);
    expect(await storedPairs(page)).toEqual([
      { color1: '#10b981', color2: '#000000' },
      { color1: '#aabbcc', color2: '#006bb4' },
    ]);
  });

  test('applies an uploaded pair to the color fields', async ({ page }) => {
    await uploadCsv(page, csv('1,#10b981,#000000'));
    await page.getByRole('button', { name: /^Apply pair 1/ }).click();

    await expect(page.getByRole('textbox', { name: 'Color 1: color code' })).toHaveValue('#10b981');
    await expect(page.getByRole('textbox', { name: 'Color 2: color code' })).toHaveValue('#000000');
  });

  test('drops everything after the fifth pair', async ({ page }) => {
    await uploadCsv(page, csv(...sevenRows));

    await expect(page.getByText('Loaded 5 pairs, dropped 2 over the limit of 5')).toBeVisible();
    await expectPairCount(page, 5);
    expect((await downloadCsv(page)).content).toBe(csv(...sevenRows.slice(0, 5)));
  });

  test('a downloaded file can be uploaded back', async ({ page }) => {
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const { content } = await downloadCsv(page);
    await page.getByRole('button', { name: 'Remove pair 1' }).click();
    await expectPairCount(page, 0);

    await uploadCsv(page, content);

    expect(await storedPairs(page)).toEqual([SAVED]);
  });

  test('the same file can be uploaded twice', async ({ page }) => {
    const file = csv('1,#10b981,#000000');
    await uploadCsv(page, file);
    await page.getByRole('button', { name: 'Remove pair 1' }).click();

    await uploadCsv(page, file);

    await expectPairCount(page, 1);
  });

  test('takes only color codes from a malicious file', async ({ page }) => {
    const dialogs: string[] = [];
    page.on('dialog', (dialog) => {
      dialogs.push(dialog.message());
      return dialog.dismiss();
    });

    await uploadCsv(
      page,
      csv(
        '1,=1+1,#006bb4',
        '2,#006bb4,@SUM(A1)',
        '3,<img src=x onerror=alert(1)>,#006bb4',
        '4,#006bb4,#000000,=1+1',
        '=HYPERLINK("http://example.com"),#10b981,#000000',
      ),
    );

    await expect(page.getByText('Loaded 1 pair, skipped 4 invalid rows')).toBeVisible();
    expect(await storedPairs(page)).toEqual([{ color1: '#10b981', color2: '#000000' }]);
    expect((await downloadCsv(page)).content).toBe(csv('1,#10b981,#000000'));
    expect(dialogs).toEqual([]);
  });
});

test.describe('with a saved pair', () => {
  test.beforeEach(async ({ page }) => {
    await openWithStorage(page, [SAVED]);
  });

  test('replaces the list after confirmation', async ({ page }) => {
    const messages: string[] = [];
    page.on('dialog', (dialog) => {
      messages.push(dialog.message());
      return dialog.accept();
    });

    await uploadCsv(page, csv('1,#10b981,#000000'));

    await expect(page.getByText('Loaded 1 pair')).toBeVisible();
    expect(messages).toEqual(['Replace your saved pairs with the pairs from the file?']);
    expect(await storedPairs(page)).toEqual([{ color1: '#10b981', color2: '#000000' }]);
  });

  test('keeps the list when the replacement is cancelled', async ({ page }) => {
    const dialog = page.waitForEvent('dialog');
    page.once('dialog', (d) => d.dismiss());

    await uploadCsv(page, csv('1,#10b981,#000000'));
    await dialog;

    await expectPairCount(page, 1);
    expect(await storedPairs(page)).toEqual([SAVED]);
  });

  test('does not ask when nothing would be lost', async ({ page }) => {
    // an unexpected dialog is dismissed by default, which would cancel the upload
    await uploadCsv(page, csv('1,#de443b,#006bb4', '2,#10b981,#000000'));

    await expect(page.getByText('Loaded 2 pairs')).toBeVisible();
    await expectPairCount(page, 2);
  });

  const rejected: [string, string | Buffer, string][] = [
    ['an empty file', '', 'No color pairs found'],
    ['a file with other columns', 'name,email\r\na,b\r\n', 'No color pairs found'],
    ['a file with only formulas', csv('1,=1+1,+1'), 'No color pairs found'],
    ['a binary file', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0xff]), 'No color pairs found'],
    ['a file that is too large', csv(...Array(600).fill('1,#10b981,#000000')), 'too large'],
  ];

  for (const [title, content, message] of rejected) {
    test(`keeps the list after ${title}`, async ({ page }) => {
      await uploadCsv(page, content);

      await expect(page.getByText(message)).toBeVisible();
      expect(await storedPairs(page)).toEqual([SAVED]);
    });
  }
});
