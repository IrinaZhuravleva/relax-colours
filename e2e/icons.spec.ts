import { expect, test, type APIRequestContext } from '@playwright/test';

// reads the size and color type from the header of a PNG file
async function pngInfo(request: APIRequestContext, url: string) {
  const response = await request.get(url);
  expect(response.ok(), url).toBe(true);
  expect(response.headers()['content-type'], url).toContain('image/png');
  const data = await response.body();
  return {
    width: data.readUInt32BE(16),
    height: data.readUInt32BE(20),
    // 2 is RGB without transparency
    colorType: data.readUInt8(25),
  };
}

test('the favicons are linked and available', async ({ page, request }) => {
  await page.goto('/');
  const links = page.locator('link[rel="icon"]');
  await expect(links).toHaveCount(2);

  for (const href of await links.evaluateAll((nodes) => nodes.map((n) => n.getAttribute('href')!))) {
    expect((await request.get(href)).ok(), href).toBe(true);
  }
});

test('the iPhone home screen icon is an opaque 180px square', async ({ page, request }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');

  expect(await pngInfo(request, href!)).toEqual({ width: 180, height: 180, colorType: 2 });
});

test('the page declares an app name and full-screen mode', async ({ page }) => {
  await page.goto('/');
  const meta = (name: string) => page.locator(`meta[name="${name}"]`);

  await expect(meta('apple-mobile-web-app-title')).toHaveAttribute('content', 'Relax');
  await expect(meta('apple-mobile-web-app-capable')).toHaveAttribute('content', 'yes');
  await expect(meta('viewport')).toHaveAttribute('content', /viewport-fit=cover/);
});

test('every manifest icon has the declared size', async ({ request }) => {
  const manifest = await (await request.get('/manifest.webmanifest')).json();

  expect(manifest.display).toBe('standalone');
  for (const icon of manifest.icons) {
    const { width, height } = await pngInfo(request, icon.src);
    expect(`${width}x${height}`, icon.src).toBe(icon.sizes);
  }
});
