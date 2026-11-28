import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const STORAGE_KEY = 'relax.saved-pairs';
const HEADER = 'pair,color1,color2\r\n';
const FORMULAS = [
  '=1+1',
  '=HYPERLINK("http://example.com","click")',
  '+1',
  '-1',
  '@SUM(A1)',
  '#de443b,=1+1',
  '#de443b\r\n=1+1',
];

// puts raw data into localStorage and reloads, so the app reads it on start
async function openWithStorage(page: Page, records: unknown[]): Promise<void> {
  await page.goto('/');
  await page.evaluate(
    ([key, value]) => localStorage.setItem(key, value),
    [STORAGE_KEY, JSON.stringify(records)] as const,
  );
  await page.reload();
  await openPanel(page);
}

async function openPanel(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Color settings' }).click();
}

async function downloadCsv(page: Page): Promise<{ name: string; content: string }> {
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download CSV' }).click();
  const download = await downloadPromise;
  return {
    name: download.suggestedFilename(),
    content: await readFile(await download.path(), 'utf8'),
  };
}

const malicious = [
  ...FORMULAS.flatMap((formula) => [
    { color1: formula, color2: '#006bb4' },
    { color1: '#006bb4', color2: formula },
  ]),
  { color1: '#10b981', color2: '#000000', name: '=1+1' },
];

test('formulas from localStorage do not reach the downloaded file', async ({ page }) => {
  await openWithStorage(page, malicious);

  const file = await downloadCsv(page);

  expect(file.name).toBe('relax-color-pairs.csv');
  expect(file.content).toBe(`${HEADER}1,#10b981,#000000\r\n`);
});

test('formulas from localStorage do not reach the clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openWithStorage(page, malicious);

  await page.getByRole('button', { name: 'Copy CSV' }).click();
  await expect(page.getByText('Copied to clipboard')).toBeVisible();

  const copied = await page.evaluate(() => navigator.clipboard.readText());
  // the operating system may convert line endings in the clipboard
  expect(copied.replace(/\r\n/g, '\n')).toBe('pair,color1,color2\n1,#10b981,#000000\n');
});

test('export is disabled when no stored record is valid', async ({ page }) => {
  await openWithStorage(page, [{ color1: '=1+1', color2: '@SUM(A1)' }]);

  await expect(page.getByRole('button', { name: 'Download CSV' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Copy CSV' })).toBeDisabled();
});

for (const formula of ['=1+1', '+1', '@SUM(A1)', '#de443b,=1+1']) {
  test(`typing ${formula} into a color field changes nothing`, async ({ page }) => {
    await page.goto('/');
    await openPanel(page);
    const field = page.getByRole('textbox', { name: 'Color 1: color code' });

    await field.fill(formula);
    await field.press('Enter');
    await expect(field).toHaveValue('#de443b');

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const file = await downloadCsv(page);

    expect(file.content).toBe(`${HEADER}1,#de443b,#006bb4\r\n`);
  });
}

test('a valid typed color is saved and exported', async ({ page }) => {
  await page.goto('/');
  await openPanel(page);
  const field = page.getByRole('textbox', { name: 'Color 1: color code' });

  await field.fill('ABC');
  await field.press('Enter');
  await expect(field).toHaveValue('#aabbcc');

  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const file = await downloadCsv(page);

  expect(file.content).toBe(`${HEADER}1,#aabbcc,#006bb4\r\n`);
});
