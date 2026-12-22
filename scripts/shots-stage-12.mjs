/**
 * Stage 12 screenshots.
 *  1. The production rehearsal: a fresh database with `seed:prod` only, NODE_ENV=production,
 *     on port 4300. What a new staging site looks like before VTpass is connected.
 *  2. Accessibility fixes, on the e2e server (port 4100).
 *   PROD_BASE=http://127.0.0.1:4300 NODE_ENV=test node scripts/shots-stage-12.mjs
 */
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { TOTP, Secret } from 'otpauth';
import { createCustomer, createStaff, db } from '../tests/e2e/helpers/db.js';

if (process.env.NODE_ENV === 'production') throw new Error('Not for production.');
const prod = process.env.PROD_BASE || 'http://127.0.0.1:4300';
const test = 'http://127.0.0.1:4100';
const out = 'docs/screenshots/stage-12-hardening';
mkdirSync(out, { recursive: true });
const VP = [
  [1440, 900],
  [768, 1024],
  [390, 844],
];
const b = await chromium.launch();
const shot = (p, name, w) => p.screenshot({ path: `${out}/${name}-${w}.png` });
const ready = async (p) => {
  await p.locator('main h1').first().waitFor();
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(600);
};
const ctxFor = async (base, w, h) => {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  await ctx.addCookies([{ name: 'nine_consent', value: 'essential', url: base }]);
  return ctx;
};

// 1. Production rehearsal. One admin session for all widths: a 2FA code is accepted once.
for (const [w, h] of VP) {
  const ctx = await ctxFor(prod, w, h);
  const p = await ctx.newPage();
  for (const [path, name] of [
    ['/', 'prod-home'],
    ['/services', 'prod-services'],
  ]) {
    await p.goto(prod + path);
    await ready(p);
    await shot(p, name, w);
  }
  await ctx.close();
}
{
  const ctx = await ctxFor(prod, 1440, 900);
  const p = await ctx.newPage();
  await p.goto(`${prod}/admin/login`);
  await p.getByLabel('Email or phone number').fill('owner@thenineenergy.com');
  await p.getByRole('textbox', { name: 'Password', exact: true }).fill('Rehearsal-Pass-2026!');
  await p.getByRole('button', { name: /sign in/i }).click();
  await p.getByLabel('6-digit code').waitFor();
  for (const [w, h] of VP) {
    await p.setViewportSize({ width: w, height: h });
    await ready(p);
    await shot(p, 'prod-admin-2fa-required', w);
  }
  await p.setViewportSize({ width: 1440, height: 900 });
  const key = (await p.getByText(/^[A-Z2-7]{4}( [A-Z2-7]{4}){3,}$/).innerText()).replace(/\s/g, '');
  await p.getByLabel('6-digit code').fill(new TOTP({ secret: Secret.fromBase32(key) }).generate());
  await p.getByRole('button', { name: 'Turn on' }).click();
  await p
    .getByRole('button', { name: /continue|done|go to/i })
    .first()
    .click({ timeout: 5000 })
    .catch(() => {});
  for (const [path, name] of [
    ['/admin', 'prod-admin-dashboard'],
    ['/admin/settings/integrations', 'prod-admin-integrations'],
  ]) {
    for (const [w, h] of VP) {
      await p.setViewportSize({ width: w, height: h });
      await p.goto(prod + path);
      await ready(p);
      if (!p.url().includes(path)) throw new Error(`not signed in at ${w}px: ${p.url()}`);
      await shot(p, name, w);
    }
  }
  await ctx.close();
}

// 2. Accessibility fixes (test server)
const c = await createCustomer({ balance: 500_000 });
const staff = await createStaff(['super_admin']);
for (const [w, h] of VP) {
  const ctx = await ctxFor(test, w, h);
  const p = await ctx.newPage();
  await p.goto(`${test}/login?next=%2Fapp`);
  await p.getByLabel('Email or phone number').fill(c.email);
  await p.getByRole('textbox', { name: 'Password', exact: true }).fill(c.password);
  await p.getByRole('button', { name: 'Sign in' }).click();
  await p.waitForURL(/\/app$/);
  await p.goto(`${test}/app/buy/not-a-service`);
  await ready(p);
  await shot(p, 'a11y-service-unavailable-h1', w);
  await p.goto(`${test}/app/wallet`);
  await ready(p);
  await p.getByLabel('From').focus();
  await p.getByLabel('From').scrollIntoViewIfNeeded();
  await p.keyboard.press('Shift+Tab');
  await p.keyboard.press('Tab');
  await p.waitForTimeout(300);
  await shot(p, 'a11y-keyboard-focus', w);
  await ctx.close();
}
{
  const ctx = await ctxFor(test, 1440, 900);
  const p = await ctx.newPage();
  await p.goto(`${test}/admin/login`);
  await p.getByLabel('Email or phone number').fill(staff.email);
  await p.getByRole('textbox', { name: 'Password', exact: true }).fill(staff.password);
  await p.getByRole('button', { name: /sign in/i }).click();
  await p.getByLabel('Code').fill(new TOTP({ secret: Secret.fromBase32(staff.secret) }).generate());
  await p.getByRole('button', { name: 'Verify and sign in' }).click();
  await p.locator('main h1').first().waitFor();
  await p.goto(`${test}/admin/content/pages`);
  await ready(p);
  await p.getByRole('region', { name: 'Page preview' }).focus();
  await p.waitForTimeout(300);
  await shot(p, 'a11y-cms-preview-scrollable', 1440);
  await ctx.close();
}
await b.close();
await db.destroy();
console.log('done');
