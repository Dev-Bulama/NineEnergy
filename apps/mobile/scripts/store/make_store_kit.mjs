/**
 * Builds the Google Play kit in apps/mobile/store/play-store/:
 *   splash/       the app's splash screen as images, at common phone sizes
 *   listing/      app icon (512), feature graphic (1024 × 500)
 *   screenshots/  captioned phone screenshots (1080 × 1920)
 *   tablet-7in/   captioned 7-inch tablet screenshots (1200 × 1920)
 *   tablet-10in/  captioned 10-inch tablet screenshots (1600 × 2560)
 * and the App Store kit in apps/mobile/store/app-store/:
 *   iphone-6.9in/, iphone-6.5in/  captioned iPhone screenshots (1320 × 2868, 1284 × 2778)
 *   listing/      app icon (1024, no transparency)
 *
 * Usage (from the repo root), fresh app screenshots first:
 *   node apps/mobile/preview/shoot.mjs /tmp/appshots
 *   SHOT_SIZE=600x960 node apps/mobile/preview/shoot.mjs /tmp/tab7
 *   SHOT_SIZE=800x1280 node apps/mobile/preview/shoot.mjs /tmp/tab10
 *   node apps/mobile/scripts/store/make_store_kit.mjs /tmp/appshots /tmp/tab7 /tmp/tab10
 * The tablet folders are optional.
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
const tab7 = process.argv[3] && path.resolve(process.argv[3]);
const tab10 = process.argv[4] && path.resolve(process.argv[4]);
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
/**
 * One set of captioned screenshots. Sizes are in output pixels; `scale` grows the headline and
 * device frame with the canvas (1 = phone, 1080 wide).
 */
async function captioned({
  from,
  folder,
  width,
  height,
  fastlaneDir,
  base = out,
  screens = SCREENS,
}) {
  const k = width / 1080;
  const top = Math.round(420 * k * (height / width / (1920 / 1080)));
  await mkdir(path.join(base, folder), { recursive: true });
  if (fastlaneDir) await mkdir(path.join(meta, fastlaneDir), { recursive: true });
  for (const [i, [name, line1, line2]] of screens.entries()) {
    const png = await readFile(path.join(from, `${name}.png`));
    const ratio = png.readUInt32BE(20) / png.readUInt32BE(16); // PNG header: height / width
    // Wide enough that the screen runs off the bottom edge, as in a hand-held photo.
    const deviceW = Math.round(
      Math.min(width * 0.86, Math.max(width * 0.705, ((height - top) / ratio) * 1.06)),
    );
    const shot = `data:image/png;base64,${png.toString('base64')}`;
    const file = path.join(
      base,
      `${folder}/${String(i + 1).padStart(2, '0')}-${name.replace(/^\d+[a-z]?-/, '')}.png`,
    );
    await render(
      `<div style="width:${width}px;height:${height}px;position:relative;overflow:hidden;
          background:radial-gradient(120% 70% at 85% 0%,rgba(251,188,4,.28),transparent 60%),
                     radial-gradient(90% 60% at 0% 100%,rgba(234,67,53,.18),transparent 60%),${BG}">
        <div style="padding:${110 * k}px ${80 * k}px 0;text-align:center">
          <h1 style="font:800 ${84 * k}px/1.08 Poppins;color:#fff;letter-spacing:-1px">${line1}<br><span style="color:${YELLOW}">${line2}</span></h1>
        </div>
        <div style="position:absolute;left:50%;top:${top}px;transform:translateX(-50%);
            width:${deviceW}px;border-radius:${72 * k}px;background:#151517;padding:${18 * k}px;
            box-shadow:0 0 0 2px #2a2a2e,0 40px 120px rgba(0,0,0,.6),0 0 90px rgba(251,188,4,.12)">
          <img src="${shot}" style="width:100%;height:auto;border-radius:${56 * k}px;display:block">
        </div>
      </div>`,
      width,
      height,
      file,
    );
    if (fastlaneDir) await copyFile(file, path.join(meta, `${fastlaneDir}/${path.basename(file)}`));
  }
}

await captioned({
  from: shots,
  folder: 'screenshots',
  width: 1080,
  height: 1920,
  fastlaneDir: 'phoneScreenshots',
});
if (tab7)
  await captioned({
    from: tab7,
    folder: 'tablet-7in',
    width: 1200,
    height: 1920,
    fastlaneDir: 'sevenInchScreenshots',
  });
if (tab10)
  await captioned({
    from: tab10,
    folder: 'tablet-10in',
    width: 1600,
    height: 2560,
    fastlaneDir: 'tenInchScreenshots',
  });
// ── App Store (iPhone only): 6.9-inch is required, 6.5-inch for older iPhones' listings.
const iosOut = path.join(mobile, 'store/app-store');
const IOS_SCREENS = SCREENS.map((s) =>
  s[0] === '18-unlock' ? ['19a-settings-face-id', 'Secured with', 'Face ID and PIN'] : s,
);
await captioned({
  from: shots,
  folder: 'iphone-6.9in',
  width: 1320,
  height: 2868,
  base: iosOut,
  screens: IOS_SCREENS,
});
await captioned({
  from: shots,
  folder: 'iphone-6.5in',
  width: 1284,
  height: 2778,
  base: iosOut,
  screens: IOS_SCREENS,
});
await mkdir(path.join(iosOut, 'listing'), { recursive: true });
await copyFile(
  path.join(mobile, 'ios/NineEnergy/Images.xcassets/AppIcon.appiconset/AppIcon-1024.png'),
  path.join(iosOut, 'listing/app-icon-1024.png'),
);

await browser.close();
console.log(`Store kits written to ${path.relative(root, out)} and ${path.relative(root, iosOut)}`);
