/**
 * Stage 8 screenshots (content engine), run against the e2e server (test database):
 *   node scripts/e2e-server.mjs &
 *   NODE_ENV=test node scripts/seed-demo-activity.mjs && node scripts/shots-stage-08.mjs
 */
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { TOTP, Secret } from 'otpauth';
import { createCustomer, createStaff, db } from '../tests/e2e/helpers/db.js';

if (process.env.NODE_ENV === 'production') throw new Error('Not for production.');
const base = 'http://127.0.0.1:4100';
const out = 'docs/screenshots/stage-08-content';
mkdirSync(out, { recursive: true });
const VP = [
  [1440, 900],
  [768, 1024],
  [390, 844],
];

// Test database only: start from a clean slate of banners (e2e runs leave theirs behind).
await db('banners').update({ status: 'archived' });
const e2eStaff = db('users').where('email', 'like', 'e2e%@example.com').select('id');
await db('user_roles')
  .whereIn('user_id', e2eStaff)
  .whereIn('role_id', db('roles').where({ is_staff: true }).select('id'))
  .del();

/** Simple brand artwork: dark card, yellow glow, big headline. */
const art = (w, h, headline, sub, accent = '#FBBC04') =>
  sharp(
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
      <defs>
        <radialGradient id="g" cx="85%" cy="40%" r="70%">
          <stop offset="0" stop-color="${accent}" stop-opacity="0.85"/>
          <stop offset="0.45" stop-color="${accent}" stop-opacity="0.18"/>
          <stop offset="1" stop-color="#050505" stop-opacity="1"/>
        </radialGradient>
      </defs>
      <rect width="100%" height="100%" fill="#050505"/>
      <rect width="100%" height="100%" fill="url(#g)"/>
      <circle cx="${w * 0.8}" cy="${h * 0.45}" r="${Math.min(w, h) * 0.22}" fill="none" stroke="${accent}" stroke-width="${Math.min(w, h) * 0.03}"/>
      <text x="${w * 0.8}" y="${h * 0.45 + Math.min(w, h) * 0.07}" font-family="DejaVu Sans, sans-serif" font-weight="700" font-size="${Math.min(w, h) * 0.2}" fill="${accent}" text-anchor="middle">${sub}</text>
      <text x="${w * 0.06}" y="${h * 0.86}" font-family="DejaVu Sans, sans-serif" font-weight="700" font-size="${Math.min(w, h) * 0.075}" fill="#FFFFFF" opacity="0.9">${headline}</text>
    </svg>`),
  )
    .png()
    .toBuffer();

const browser = await chromium.launch();

async function adminPage(w, h) {
  const s = await createStaff(['super_admin']);
  await db('users').where({ email: s.email }).update({ first_name: 'Tijani', last_name: 'Bulama' });
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.goto(`${base}/admin/login`);
  await page.getByLabel('Email or phone number').fill(s.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(s.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Code').fill(new TOTP({ secret: Secret.fromBase32(s.secret) }).generate());
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
  await page.getByRole('heading', { name: /Welcome back/ }).waitFor();
  return { page, ctx };
}

const call = (page, method, path, body) =>
  page.evaluate(
    async ([m, p, b]) => {
      const csrf = document.cookie.match(/(?:^|; )nine_csrf=([^;]*)/)?.[1];
      const r = await fetch(`/api/v1${p}`, {
        method: m,
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(csrf ? { 'X-CSRF-Token': decodeURIComponent(csrf) } : {}),
        },
        body: b ? JSON.stringify(b) : undefined,
      });
      const json = await r.json().catch(() => null);
      if (!r.ok) throw new Error(`${m} ${p}: ${r.status} ${JSON.stringify(json)}`);
      return json;
    },
    [method, path, body],
  );

// Set up the banners once, as an admin.
const setup = await adminPage(1440, 900);
const upload = async (buf) =>
  (
    await call(setup.page, 'POST', '/admin/banners/images', {
      contentBase64: buf.toString('base64'),
    })
  ).image;
const img = {
  flyer: await upload(await art(1200, 900, 'This weekend only', '-20%')),
  landing1: await upload(await art(1600, 600, '', 'kWh')),
  landing2: await upload(await art(1600, 600, '', 'LPG', '#E76624')),
  dash: await upload(await art(1400, 800, '', '5%')),
  inline: await upload(await art(900, 450, '', '₦', '#00A888')),
};
const media = (i, alt) => ({
  image: i.key,
  imageWidth: i.width,
  imageHeight: i.height,
  imageAlt: alt,
});
const common = {
  platforms: ['web', 'ios', 'android'],
  audience: { kind: 'all' },
  frequency: { kind: 'always' },
  publish: true,
};
const popup = await call(setup.page, 'POST', '/admin/banners', {
  ...common,
  type: 'popup',
  placement: 'home',
  name: 'Weekend data deal',
  title: '20% off data this weekend',
  body: 'Every network, every plan, until Sunday midnight.',
  ctaText: 'Buy data',
  ctaLink: 'service:data',
  allowNeverAgain: true,
  frequency: { kind: 'daily' },
  ...media(img.flyer, 'Twenty percent off data this weekend'),
});
for (const b of [
  {
    type: 'hero',
    placement: 'landing',
    name: 'Landing: electricity',
    title: 'Electricity tokens in seconds',
    body: 'Every DisCo, prepaid and postpaid. Token on screen, by SMS and email.',
    ctaText: 'Buy electricity',
    ctaLink: '/services/electricity',
    priority: 10,
    ...media(img.landing1, 'A glowing bulb'),
  },
  {
    type: 'hero',
    placement: 'landing',
    name: 'Landing: gas',
    title: 'Cooking gas, delivered',
    body: 'Order a refill and track it to your door.',
    ctaText: 'Order gas',
    ctaLink: '/services/gas',
    ...media(img.landing2, 'A gas cylinder'),
  },
  {
    type: 'hero',
    placement: 'dashboard',
    name: 'Dashboard: cashback',
    title: 'Top up more, save more',
    body: 'Earn 5% cashback on data bundles this month.',
    ctaText: 'See offers',
    ctaLink: '/app/referrals',
    ...media(img.dash, 'Five percent cashback'),
  },
  {
    type: 'inline',
    placement: 'dashboard_services',
    name: 'Inline: refer',
    title: 'Invite a friend, both get ₦500',
    body: 'When they make their first purchase.',
    ctaText: 'Invite friends',
    ctaLink: '/app/referrals',
    ...media(img.inline, ''),
  },
  {
    type: 'marquee',
    placement: 'home',
    name: 'Ticker',
    body: 'New: pay your DSTV and GOtv from your wallet · Gas delivery now in Abuja and Kano',
    style: { speed: 'normal', background: '#FBBC04', color: '#000000' },
  },
  {
    type: 'announcement',
    placement: 'top',
    name: 'Maintenance notice',
    title: 'Heads up:',
    body: 'IKEDC tokens may be slow between 1am and 3am on Sunday for planned maintenance.',
    style: { tone: 'warning' },
  },
])
  await call(setup.page, 'POST', '/admin/banners', { ...common, ...b });

// Two weeks of views and clicks for the pop-up's analytics (test database only).
const row = await db('banners').where({ public_id: popup.id }).first('id');
const events = [];
for (let d = 13; d >= 0; d -= 1) {
  const day = new Date(Date.now() - d * 864e5);
  const views = 40 + Math.round(30 * Math.sin(d / 2) + 25);
  for (let i = 0; i < views; i += 1) {
    const platform = i % 5 === 0 ? 'ios' : i % 3 === 0 ? 'android' : 'web';
    const at = new Date(day.getTime() - i * 60_000);
    const vid = `shot${d}x${i % 37}`;
    events.push({
      banner_id: row.id,
      visitor_id: vid,
      platform,
      type: 'impression',
      created_at: at,
    });
    if (i % 9 === 0)
      events.push({ banner_id: row.id, visitor_id: vid, platform, type: 'click', created_at: at });
    if (i % 7 === 0)
      events.push({
        banner_id: row.id,
        visitor_id: vid,
        platform,
        type: 'dismiss',
        created_at: at,
      });
  }
}
for (let i = 0; i < events.length; i += 500)
  await db('banner_events').insert(events.slice(i, i + 500));
await setup.ctx.close();

const settle = async (page) => {
  await page
    .locator('[aria-busy="true"], .animate-pulse')
    .first()
    .waitFor({ state: 'detached', timeout: 8000 })
    .catch(() => {});
  await page.waitForTimeout(700);
};

for (const [w, h] of VP) {
  // Admin
  const { page, ctx } = await adminPage(w, h);
  const shots = [
    ['admin-banners', '/admin/content'],
    ['admin-editor', `/admin/content/${popup.id}`],
    ['admin-new-marquee', '/admin/content/new?type=marquee'],
    ['admin-site-text', '/admin/content/site'],
    ['admin-pages', '/admin/content/pages'],
    ['admin-faqs', '/admin/content/faqs'],
  ];
  for (const [name, path] of shots) {
    await page.goto(base + path);
    await page.locator('main h1').first().waitFor();
    await settle(page);
    if (name === 'admin-new-marquee') {
      await page.getByLabel('Name (staff only)').fill('Gas delivery ticker');
      await page
        .getByLabel('Message')
        .fill('Free gas delivery this weekend on orders above ₦15,000');
      await page.waitForTimeout(800);
    }
    await page.screenshot({ path: `${out}/${name}-${w}.png`, fullPage: true });
  }
  await page.goto(`${base}/admin/content/${popup.id}`);
  await page.getByRole('tab', { name: 'Phone' }).click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${out}/admin-editor-phone-${w}.png`, fullPage: true });
  await ctx.close();

  // Visitor: landing page with the slider and the announcement bar.
  const vctx = await browser.newContext({
    viewport: { width: w, height: h },
    deviceScaleFactor: 2,
  });
  const visitor = await vctx.newPage();
  await visitor.goto(base);
  await visitor.getByRole('region', { name: 'Promotions' }).scrollIntoViewIfNeeded();
  await settle(visitor);
  await visitor.screenshot({ path: `${out}/landing-${w}.png`, fullPage: true });
  await vctx.close();

  // Customer: pop-up, then the dashboard with the marquee, slides and inline ad.
  const c = await createCustomer({ balance: 1_250_000 });
  await db('users').where({ email: c.email }).update({ first_name: 'Amaka', last_name: 'Obi' });
  const cctx = await browser.newContext({
    viewport: { width: w, height: h },
    deviceScaleFactor: 2,
  });
  const cp = await cctx.newPage();
  await cp.goto(`${base}/login`);
  await cp.getByLabel('Email or phone number').fill(c.email);
  await cp.getByRole('textbox', { name: 'Password', exact: true }).fill(c.password);
  await cp.getByRole('button', { name: 'Sign in' }).click();
  const dialog = cp.getByRole('dialog', { name: '20% off data this weekend' });
  await dialog.waitFor();
  await cp.waitForTimeout(900);
  await cp.screenshot({ path: `${out}/dashboard-popup-${w}.png` });
  await dialog.getByRole('button', { name: 'Not now' }).click();
  await settle(cp);
  await cp.screenshot({ path: `${out}/dashboard-${w}.png`, fullPage: true });
  await cctx.close();
}
await browser.close();
await db.destroy();
console.log(`saved to ${out}`);
