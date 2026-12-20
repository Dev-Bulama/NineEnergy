/**
 * Capture screens at desktop/tablet/mobile widths.
 *   node scripts/screenshots.mjs <stage-folder> <name>=<path> [<name>=<path> ...]
 *   e.g. node scripts/screenshots.mjs stage-00-setup placeholder=/ not-found=/nope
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
    const [name, route] = pair.split('=');
    await page.goto(base + route, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    const file = path.join(outDir, `${name}-${vp.width}.png`);
    await page.screenshot({ path: file, fullPage: true });
    console.log('saved', path.relative(process.cwd(), file));
  }
  await ctx.close();
}
await browser.close();
