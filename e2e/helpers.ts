import { readFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';

export const STORAGE_KEY = 'relax.saved-pairs';
export const HEADER = 'pair,color1,color2\r\n';

export async function openPanel(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Color settings' }).click();
}

// puts raw data into localStorage and reloads, so the app reads it on start
export async function openWithStorage(page: Page, records: unknown[]): Promise<void> {
  await page.goto('/');
  await page.evaluate(
    ([key, value]) => localStorage.setItem(key, value),
    [STORAGE_KEY, JSON.stringify(records)] as const,
  );
  await page.reload();
  await openPanel(page);
}

export async function downloadCsv(page: Page): Promise<{ name: string; content: string }> {
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download CSV' }).click();
  const download = await downloadPromise;
  return {
    name: download.suggestedFilename(),
    content: await readFile(await download.path(), 'utf8'),
  };
}

// chooses a file the way a user does: through the Upload CSV button
export async function uploadCsv(page: Page, content: string | Buffer): Promise<void> {
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload CSV' }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles({
    name: 'pairs.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(content),
  });
}

export async function storedPairs(page: Page): Promise<unknown> {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), STORAGE_KEY);
}

export async function expectPairCount(page: Page, count: number): Promise<void> {
  await expect(page.getByRole('button', { name: /^Apply pair/ })).toHaveCount(count);
}
