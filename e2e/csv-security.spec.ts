import { expect, test } from '@playwright/test';
import { HEADER, downloadCsv, openPanel, openWithStorage } from './helpers';

const FORMULAS = [
  '=1+1',
  '=HYPERLINK("http://example.com","click")',
  '+1',
  '-1',
  '@SUM(A1)',
  '#de443b,=1+1',
  '#de443b\r\n=1+1',
];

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

test('export is disabled when no stored record is valid', async ({ page }) => {
  await openWithStorage(page, [{ color1: '=1+1', color2: '@SUM(A1)' }]);

  await expect(page.getByRole('button', { name: 'Download CSV' })).toBeDisabled();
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
