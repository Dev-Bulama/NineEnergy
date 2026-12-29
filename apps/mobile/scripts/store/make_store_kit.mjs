/**
 * Builds the Google Play kit in apps/mobile/store/play-store/:
 *   splash/       the app's splash screen as images, at common phone sizes
 *   listing/      app icon (512), feature graphic (1024 × 500)
 *   screenshots/  captioned phone screenshots (1080 × 1920)
 *
 * Usage (from the repo root):
 *   node apps/mobile/preview/shoot.mjs /tmp/appshots     # fresh app screenshots first
 *   node apps/mobile/scripts/store/make_store_kit.mjs /tmp/appshots
 */
/* global document */
/* eslint-disable no-console */
import { chromium } from 'playwright';
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const mobile = path.resolve(here, '../..');
const root = path.resolve(mobile, '../..');
const shots = path.resolve(process.argv[2] || '/tmp/appshots');
const out = path.join(mobile, 'store/play-store');
const res = path.join(mobile, 'android/app/src/main/res');

const b64 = async (p) => (await readFile(p)).toString('base64');
const font = async (pkg, file) =>
  `url(data:font/woff2;base64,${await b64(path.join(root, 'node_modules/@fontsource', pkg, 'files', file))})`;
const FONTS = `
@font-face{font-family:Poppins;font-weight:800;src:${await font('poppins', 'poppins-latin-800-normal.woff2')}}
@font-face{font-family:Poppins;font-weight:700;src:${await font('poppins', 'poppins-latin-700-normal.woff2')}}
@font-face{font-family:Inter;font-weight:500;src:${await font('inter', 'inter-latin-500-normal.woff2')}}
*{margin:0;box-sizing:border-box}`;
const BG = '#050505';
const YELLOW = '#FBBC04';

const icon = `data:image/png;base64,${await b64(path.join(res, 'drawable-xxxhdpi/splash_icon.png'))}`;
const branding = `data:image/png;base64,${await b64(path.join(res, 'drawable-xxxhdpi/splash_branding.png'))}`;

const browser = await chromium.launch();
const render = async (html, width, height, file) => {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><style>${FONTS}</style>${html}`);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
  await page.screenshot({ path: file });
  await page.close();
};

// ── Splash: exactly what Android 12+ draws (background, 288dp icon box, branding at the bottom)
await mkdir(path.join(out, 'splash'), { recursive: true });
for (const [w, h] of [
  [1080, 1920],
  [1080, 2400],
  [1440, 3200],
]) {
  const dp = w / 411; // a typical 411dp-wide phone
  await render(
    `<div style="width:${w}px;height:${h}px;background:${BG};position:relative">
      <img src="${icon}" style="position:absolute;width:${288 * dp}px;left:50%;top:50%;transform:translate(-50%,-50%)">
      <img src="${branding}" style="position:absolute;width:${200 * dp}px;left:50%;bottom:${48 * dp}px;transform:translateX(-50%)">
    </div>`,
    w,
    h,
    path.join(out, `splash/splash-${w}x${h}.png`),
  );
}

// ── Listing graphics (made by scripts/brand/make_assets.py)
await mkdir(path.join(out, 'listing'), { recursive: true });
const meta = path.join(mobile, 'fastlane/metadata/android/en-US/images');
await copyFile(path.join(meta, 'icon.png'), path.join(out, 'listing/app-icon-512.png'));
await copyFile(
  path.join(meta, 'featureGraphic.png'),
  path.join(out, 'listing/feature-graphic-1024x500.png'),
);

// ── Phone screenshots with a headline
const SCREENS = [
  ['10-home', 'Pay every bill', 'in one app'],
  ['22-buy-electricity', 'Electricity tokens', 'for every DisCo'],
  ['24-receipt-electricity', 'Your token,', 'right on screen'],
  ['21-buy-data', 'Data and airtime', 'on every network'],
  ['30-wallet', 'Fund your wallet', 'by card or transfer'],
  ['70-gift-shop', 'Earn a gift point', 'with every purchase'],
  ['18-unlock', 'Secured with', 'fingerprint and PIN'],
  ['71-whats-new', 'News, tips', 'and offers'],
];
await mkdir(path.join(out, 'screenshots'), { recursive: true });
await mkdir(path.join(meta, 'phoneScreenshots'), { recursive: true });
for (const [i, [name, line1, line2]] of SCREENS.entries()) {
  const shot = `data:image/png;base64,${await b64(path.join(shots, `${name}.png`))}`;
  const file = path.join(
    out,
    `screenshots/${String(i + 1).padStart(2, '0')}-${name.replace(/^\d+[a-z]?-/, '')}.png`,
  );
  await render(
    `<div style="width:1080px;height:1920px;position:relative;overflow:hidden;
        background:radial-gradient(120% 70% at 85% 0%,rgba(251,188,4,.28),transparent 60%),
                   radial-gradient(90% 60% at 0% 100%,rgba(234,67,53,.18),transparent 60%),${BG}">
      <div style="padding:110px 80px 0;text-align:center">
        <h1 style="font:800 84px/1.08 Poppins;color:#fff;letter-spacing:-1px">${line1}<br><span style="color:${YELLOW}">${line2}</span></h1>
      </div>
      <div style="position:absolute;left:50%;top:420px;transform:translateX(-50%);
          width:760px;height:1645px;border-radius:72px;background:#151517;padding:18px;
          box-shadow:0 0 0 2px #2a2a2e,0 40px 120px rgba(0,0,0,.6),0 0 90px rgba(251,188,4,.12)">
        <img src="${shot}" style="width:724px;height:auto;border-radius:56px;display:block">
      </div>
    </div>`,
    1080,
    1920,
    file,
  );
  await copyFile(file, path.join(meta, `phoneScreenshots/${path.basename(file)}`));
}
await browser.close();
console.log(`Store kit written to ${path.relative(root, out)}`);
