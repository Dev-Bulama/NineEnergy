/**
 * Stage 7 screenshots (admin), run against the e2e server with demo activity loaded:
 *   node scripts/e2e-server.mjs &
 *   NODE_ENV=test node scripts/seed-demo-activity.mjs && node scripts/shots-stage-07.mjs
 */
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { TOTP, Secret } from 'otpauth';
import { createStaff, db } from '../tests/e2e/helpers/db.js';

const base = 'http://127.0.0.1:4100';
const out = 'docs/screenshots/stage-07-admin';
mkdirSync(out, { recursive: true });
const VP = [
  [1440, 900],
  [768, 1024],
  [390, 844],
];
const PAGES = [
  ['dashboard', '/admin'],
  ['users', '/admin/users'],
  ['user-detail', null], // filled in below
  ['kyc-review', '/admin/users/kyc'],
  ['transactions', '/admin/transactions'],
  ['refund-queue', '/admin/transactions/refunds'],
  ['wallets', '/admin/wallet'],
  ['vtpass', '/admin/vtpass'],
  ['catalogue', '/admin/vtpass/catalogue'],
  ['reports-sales', '/admin/reports'],
  ['reports-funding', '/admin/reports?kind=funding'],
  ['promotions', '/admin/promotions'],
  ['support', '/admin/support'],
  ['notifications', '/admin/notifications'],
  ['settings', '/admin/settings?group=limits'],
  ['integrations', '/admin/settings/integrations'],
  ['roles', '/admin/settings/roles'],
  ['audit-log', '/admin/system'],
  ['system-health', '/admin/system?tab=health'],
];

const someone = await db('users as u')
  .join('wallets as w', 'w.user_id', 'u.id')
  .where('u.email', 'like', '%@demo.thenineenergy.test')
  .first('u.public_id');
if (someone) PAGES[2][1] = `/admin/users/${someone.public_id}`;

// Test database only: drop staff roles left on throwaway e2e accounts so the staff list is readable.
if (process.env.NODE_ENV === 'production') throw new Error('Not for production.');
const e2eStaff = db('users').where('email', 'like', 'e2e%@example.com').select('id');
await db('user_roles')
  .whereIn('user_id', e2eStaff)
  .whereIn('role_id', db('roles').where({ is_staff: true }).select('id'))
  .del();

const browser = await chromium.launch();
for (const [w, h] of VP) {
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
  for (const [name, path] of PAGES) {
    if (!path) continue;
    await page.goto(base + path);
    await page.locator('main h1').first().waitFor();
    await page
      .locator('[aria-busy="true"], .animate-pulse')
      .first()
      .waitFor({ state: 'detached', timeout: 8000 })
      .catch(() => {});
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${out}/${name}-${w}.png`, fullPage: true });
  }
  await ctx.close();
}
await browser.close();
await db.destroy();
console.log(`saved to ${out}`);
