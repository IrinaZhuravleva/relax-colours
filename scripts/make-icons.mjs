// Draws the swirl icon and renders every size the site needs into public/.
// Usage: npm run icons
import { writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const SIZE = 512;
const CENTER = SIZE / 2;
const BACKGROUND = '#162325';

// one spiral arm: it widens in the middle and twists as it moves outwards
function arm(start, color) {
  const steps = 60;
  const radius = 390;
  const twist = 4.2;
  const edge = (side) =>
    Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps;
      const width = 0.2 + 1.15 * Math.sin((Math.PI * t) / 1.25);
      const angle = start + twist * t + (side * width) / 2;
      const r = radius * t;
      return `${(CENTER + r * Math.cos(angle)).toFixed(1)} ${(CENTER + r * Math.sin(angle)).toFixed(1)}`;
    });
  return `<path fill="${color}" d="M${[...edge(-1), ...edge(1).reverse()].join('L')}Z"/>`;
}

function svg(cornerRadius) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}">
<clipPath id="shape"><rect width="${SIZE}" height="${SIZE}" rx="${cornerRadius}"/></clipPath>
<g clip-path="url(#shape)">
<rect width="${SIZE}" height="${SIZE}" fill="${BACKGROUND}"/>
${arm(0, '#de443b')}
${arm(Math.PI, '#006bb4')}
<circle cx="${CENTER}" cy="${CENTER}" r="26" fill="#4aa3e0"/>
</g>
</svg>
`;
}

const publicDir = new URL('../public/', import.meta.url);
await writeFile(new URL('favicon.svg', publicDir), svg(112));

const browser = await chromium.launch();
const page = await browser.newPage();

async function render(name, size, cornerRadius) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg(cornerRadius)}`,
  );
  // square icons stay opaque: iOS paints transparent pixels black
  await page.screenshot({
    path: new URL(name, publicDir).pathname,
    omitBackground: cornerRadius > 0,
  });
}

await render('favicon-32.png', 32, 112);
await render('apple-touch-icon.png', 180, 0);
await render('icon-192.png', 192, 0);
await render('icon-512.png', 512, 0);
await browser.close();
