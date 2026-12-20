/**
 * Capture screens at desktop/tablet/mobile widths.
 *   node scripts/screenshots.mjs <stage-folder> <name>=<path> [<name>=<path> ...]
 *   e.g. node scripts/screenshots.mjs stage-00-setup placeholder=/ not-found=/nope
 * A state can be reached by clicking a button first (viewport-only shot):
 *   modal-open=/dev/components@Open modal
 * Requires a running server (E2E_BASE_URL, default http://127.0.0.1:4100).
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const [stage, ...pairs] = process.argv.slice(2);
if (!stage || pairs.length === 0) {
  console.error('usage: node scripts/screenshots.mjs <stage-folder> name=/path ...');
  process.exit(1);
}
const base = process.env.E2E_BASE_URL || 'http://127.0.0.1:4100';
const outDir = path.resolve('docs/screenshots', stage);
fs.mkdirSync(outDir, { recursive: true });

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
];

const browser = await chromium.launch();
for (const vp of VIEWPORTS) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  for (const pair of pairs) {
    const eq = pair.indexOf('=');
    const name = pair.slice(0, eq);
    const [route, click] = pair.slice(eq + 1).split('@');
    await page.goto(base + route, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    if (click) {
      await page.getByRole('button', { name: click, exact: true }).first().click();
      await page.waitForTimeout(450); // let enter animations finish
    }
    const file = path.join(outDir, `${name}-${vp.width}.png`);
    await page.screenshot({ path: file, fullPage: !click });
    console.log('saved', path.relative(process.cwd(), file));
  }
  await ctx.close();
}
await browser.close();
