/**
 * Stage 9 screenshots (chatbot & scripts), run against the e2e server (test database):
 *   node scripts/e2e-server.mjs &
 *   node scripts/shots-stage-09.mjs
 *
 * Real chat providers can't load in the sandbox, so a small home-made demo widget stands in.
 */
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { TOTP, Secret } from 'otpauth';
import { createCustomer, createStaff, db } from '../tests/e2e/helpers/db.js';

if (process.env.NODE_ENV === 'production') throw new Error('Not for production.');
const base = 'http://127.0.0.1:4100';
const out = 'docs/screenshots/stage-09-scripts';
mkdirSync(out, { recursive: true });
const VP = [
  [1440, 900],
  [768, 1024],
  [390, 844],
];

// Test database only: a clean slate (e2e runs may leave scripts and reports behind), and no
// leftover banners covering the pages.
await db('site_scripts').del();
await db('csp_reports').del();
await db('banners').update({ status: 'archived' });

const DEMO_CHAT = `<script>
(function () {
  var b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('aria-label', 'Open chat (demo widget)');
  b.textContent = 'Chat with us';
  b.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:60;padding:14px 22px;border:0;border-radius:999px;background:#2563eb;color:#fff;font:600 15px system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.35)';
  document.body.appendChild(b);
})();
</script>`;
const GA = `<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-DEMO123"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', 'G-DEMO123');
</script>`;

const browser = await chromium.launch();

async function adminPage(w, h) {
  const s = await createStaff(['super_admin']);
  await db('users').where({ email: s.email }).update({ first_name: 'Amina', last_name: 'Yusuf' });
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

const settle = (page) =>
  page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.effect?.getTiming().iterations === Infinity || a.playState !== 'running'),
  );

// Set up once, as an admin.
const setup = await adminPage(1440, 900);
await call(setup.page, 'POST', '/admin/scripts', {
  name: 'Live chat (demo widget)',
  kind: 'chatbot',
  code: DEMO_CHAT,
  position: 'body',
  surfaces: { public: true, app: true, admin: false, mobile: true },
  cspDomains: [],
  enabled: true,
});
await call(setup.page, 'POST', '/admin/scripts', {
  name: 'Google Analytics 4',
  kind: 'analytics',
  code: GA,
  position: 'head',
  surfaces: { public: true, app: false, admin: false },
  cspDomains: ['https://www.google-analytics.com', 'https://region1.google-analytics.com'],
  enabled: true,
});
await call(setup.page, 'POST', '/admin/scripts', {
  name: 'Meta Pixel',
  kind: 'analytics',
  code: '<script async src="https://connect.facebook.net/en_US/fbevents.js"></script>',
  position: 'head',
  surfaces: { public: true, app: false, admin: false },
  cspDomains: [],
  enabled: false,
});
// What browsers might report for a widget missing an allowed domain.
const now = new Date();
await db('csp_reports').insert([
  {
    directive: 'connect-src',
    blocked: 'wss://visitor.chat.example.com',
    page: '/',
    count: 14,
    first_seen: new Date(now - 86_400_000 * 2),
    last_seen: new Date(now - 3_600_000),
  },
  {
    directive: 'img-src',
    blocked: 'https://cdn.chat.example.com',
    page: '/faqs',
    count: 3,
    first_seen: new Date(now - 86_400_000),
    last_seen: new Date(now - 7_200_000),
  },
]);
await setup.ctx.close();

for (const [w, h] of VP) {
  // Admin
  const { page, ctx } = await adminPage(w, h);
  await page.goto(`${base}/admin/settings/scripts`);
  await page.getByRole('heading', { name: 'Scripts', exact: true }).waitFor();
  await settle(page);
  await page.screenshot({ path: `${out}/admin-scripts-${w}.png`, fullPage: true });
  await page.getByRole('button', { name: 'Edit Google Analytics 4' }).click();
  await page.getByRole('dialog', { name: 'Edit script' }).waitFor();
  await settle(page);
  await page.screenshot({ path: `${out}/admin-script-editor-${w}.png` });
  await ctx.close();

  // Visitor: the chatbot on the public site (our own chat button steps aside).
  const vctx = await browser.newContext({
    viewport: { width: w, height: h },
    deviceScaleFactor: 2,
  });
  const visitor = await vctx.newPage();
  await visitor.goto(`${base}/faqs`);
  await visitor.getByRole('button', { name: 'Open chat (demo widget)' }).waitFor();
  await settle(visitor);
  await visitor.screenshot({ path: `${out}/public-chat-${w}.png` });
  await visitor.goto(`${base}/chat-widget`);
  await visitor.getByRole('button', { name: 'Open chat (demo widget)' }).waitFor();
  await visitor.screenshot({ path: `${out}/mobile-chat-page-${w}.png` });
  await vctx.close();

  // Customer: dashboard with the chatbot; the PIN step without it.
  const c = await createCustomer({ balance: 1_250_000 });
  await db('users').where({ email: c.email }).update({ first_name: 'Amaka', last_name: 'Obi' });
  const cctx = await browser.newContext({
    viewport: { width: w, height: h },
    deviceScaleFactor: 2,
  });
  const cp = await cctx.newPage();
  await cp.goto(`${base}/login?next=%2Fapp%2Fservices`);
  await cp.getByLabel('Email or phone number').fill(c.email);
  await cp.getByRole('textbox', { name: 'Password', exact: true }).fill(c.password);
  await cp.getByRole('button', { name: 'Sign in' }).click();
  await cp.getByRole('button', { name: 'Open chat (demo widget)' }).waitFor();
  await settle(cp);
  await cp.screenshot({ path: `${out}/dashboard-chat-${w}.png` });
  await cp.getByRole('link', { name: /^Airtime/ }).click();
  await cp.getByRole('heading', { name: 'Buy Airtime' }).waitFor();
  await cp.waitForLoadState('load');
  await cp.getByRole('textbox', { name: /^Phone number/ }).fill('08011111111');
  await cp.getByRole('radio', { name: 'MTN' }).click();
  await cp.getByRole('radio', { name: '₦500' }).click();
  await cp.getByRole('button', { name: 'Pay now' }).click();
  await cp.getByRole('dialog', { name: 'Enter your PIN' }).waitFor();
  await settle(cp);
  if (await cp.getByRole('button', { name: 'Open chat (demo widget)' }).count())
    throw new Error('The chat widget loaded on the PIN step.');
  await cp.screenshot({ path: `${out}/pin-step-no-scripts-${w}.png` });
  await cctx.close();
}

await db('site_scripts').del();
await db('csp_reports').del();
await browser.close();
await db.destroy();
console.log(`saved to ${out}`);
