/**
 * Screenshots of every app screen from the browser preview.
 *   node preview/shoot.mjs [outDir] [name-filter]
 * Builds the preview, serves it, and saves <outDir>/<name>.png at 390×844 (2x).
 */
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { chromium } from 'playwright';
import { SHOTS } from './shots.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(
  process.argv[2] || path.join(here, '../../../docs/screenshots/stage-13-mobile'),
);
const only = process.argv[3];
// SHOT_SIZE=800x1280 renders at a tablet size (CSS pixels); the default is a phone.
const [vw, vh] = (process.env.SHOT_SIZE || '390x844').split('x').map(Number);
const dist = path.join(here, '.dist');

await build({
  configFile: path.join(here, 'vite.config.mjs'),
  logLevel: 'warn',
  build: { outDir: dist, emptyOutDir: true },
  base: '/',
});
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
};
const server = createServer(async (req, res) => {
  const p = path.join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const file = p.endsWith('/') ? path.join(p, 'index.html') : p;
  try {
    const body = await readFile(file);
    res
      .writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' })
      .end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(0);
const base = `http://127.0.0.1:${server.address().port}/`;

await mkdir(out, { recursive: true });
const browser = await chromium.launch();
const failures = [];
for (const s of SHOTS.filter((x) => !only || x.name.includes(only))) {
  const page = await browser.newPage({
    viewport: { width: vw, height: vh },
    deviceScaleFactor: 2,
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const qs = new URLSearchParams();
  if (s.screen) qs.set('screen', s.screen);
  if (s.params) qs.set('params', JSON.stringify(s.params));
  if (s.theme) qs.set('theme', s.theme);
  if (s.signedOut) qs.set('signedOut', '1');
  if (s.state) qs.set('state', JSON.stringify(s.state));
  await page.goto(`${base}?${qs}`);
  try {
    await page.waitForFunction(() => window.__READY__ === true, null, { timeout: 15000 });
    await page.waitForLoadState('networkidle');
    if (s.act) await s.act(page);
    await page.waitForTimeout(s.wait ?? 400);
    await page.screenshot({ path: path.join(out, `${s.name}.png`) });
    console.log(`✓ ${s.name}${errors.length ? `  (page errors: ${errors.join(' | ')})` : ''}`);
  } catch (e) {
    failures.push(s.name);
    console.log(`✗ ${s.name}: ${e.message.split('\n')[0]} ${errors.join(' | ')}`);
  }
  await page.close();
}
await browser.close();
server.close();
if (failures.length) process.exitCode = 1;
