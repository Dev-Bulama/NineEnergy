/**
 * Stage 10 screenshots (gas & oil, coming-soon mode), run against the e2e server:
 *   node scripts/e2e-server.mjs &
 *   NODE_ENV=test node scripts/shots-stage-10.mjs
 */
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { TOTP, Secret } from 'otpauth';
import { createCustomer, createStaff, db } from '../tests/e2e/helpers/db.js';

if (process.env.NODE_ENV === 'production') throw new Error('Not for production.');
const base = 'http://127.0.0.1:4100';
const out = 'docs/screenshots/stage-10-gas-oil';
mkdirSync(out, { recursive: true });
const VP = [
  [1440, 900],
  [768, 1024],
  [390, 844],
];

// Test database only: clean pages, and a believable waitlist.
await db('banners').update({ status: 'archived' });
await db('site_scripts').del();
await db('waitlist').del();
const people = [
  ['gas', 'chioma.eze@example.com', '+2348031112233', 'web'],
  ['gas', 'tunde.bakare@example.com', null, 'android'],
  ['oil', 'estate.manager@example.com', '+2348099988877', 'web'],
  ['gas', 'halima.sani@example.com', '+2347065544332', 'ios'],
  ['oil', 'ifeanyi.okoro@example.com', null, 'web'],
];
for (const [i, [product, email, phone, platform]] of people.entries())
  await db('waitlist').insert({
    product,
    email,
    phone,
    platform,
    created_at: new Date(Date.now() - (i + 1) * 3_600_000 * 7),
  });

const browser = await chromium.launch();
const settle = (page) =>
  page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.effect?.getTiming().iterations === Infinity || a.playState !== 'running'),
  );

for (const [w, h] of VP) {
  const ctx = () => browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });

  // Visitor
  const v = await (await ctx()).newPage();
  await v.goto(base);
  await v.getByRole('region', { name: 'Services' }).scrollIntoViewIfNeeded();
  await settle(v);
  await v.screenshot({ path: `${out}/landing-cards-${w}.png` });
  await v.goto(`${base}/services/gas`);
  await settle(v);
  await v.screenshot({ path: `${out}/service-gas-${w}.png`, fullPage: true });

  // Customer
  const c = await createCustomer({ balance: 850_000 });
  await db('users').where({ email: c.email }).update({ first_name: 'Amaka', last_name: 'Obi' });
  const cp = await (await ctx()).newPage();
  await cp.goto(`${base}/login?next=%2Fapp%2Fservices`);
  await cp.getByLabel('Email or phone number').fill(c.email);
  await cp.getByRole('textbox', { name: 'Password', exact: true }).fill(c.password);
  await cp.getByRole('button', { name: 'Sign in' }).click();
  await cp.getByRole('button', { name: 'More', exact: true }).click();
  await cp.getByRole('list', { name: 'Coming soon' }).waitFor();
  await settle(cp);
  await cp.screenshot({ path: `${out}/pay-bills-${w}.png`, fullPage: true });
  await cp.goto(`${base}/app/soon/oil`);
  await cp.getByRole('button', { name: 'Notify me' }).click();
  await cp.getByText('You’re on the list.').waitFor();
  await settle(cp);
  await cp.screenshot({ path: `${out}/app-oil-joined-${w}.png`, fullPage: true });

  // Operations
  const s = await createStaff(['operations']);
  await db('users').where({ email: s.email }).update({ first_name: 'Musa', last_name: 'Danjuma' });
  const ap = await (await ctx()).newPage();
  await ap.goto(`${base}/admin/login`);
  await ap.getByLabel('Email or phone number').fill(s.email);
  await ap.getByRole('textbox', { name: 'Password', exact: true }).fill(s.password);
  await ap.getByRole('button', { name: 'Sign in' }).click();
  await ap.getByLabel('Code').fill(new TOTP({ secret: Secret.fromBase32(s.secret) }).generate());
  await ap.getByRole('button', { name: 'Verify and sign in' }).click();
  // /admin/login also matches /admin: wait until we've actually left the sign-in page.
  await ap.waitForURL((u) => u.pathname.startsWith('/admin') && !u.pathname.includes('login'));
  await ap.goto(`${base}/admin/gas-oil`);
  await ap.getByRole('heading', { name: 'Gas & oil', level: 1 }).waitFor();
  await settle(ap);
  await ap.screenshot({ path: `${out}/admin-gas-oil-${w}.png`, fullPage: true });
}

await browser.close();
await db.destroy();
console.log(`saved to ${out}`);
