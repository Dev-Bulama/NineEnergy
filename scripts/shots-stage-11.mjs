/**
 * Stage 11 screenshots (reseller API, bulk purchase, rewards, cookie banner), run against the
 * e2e server:
 *   node scripts/e2e-server.mjs &
 *   NODE_ENV=test node scripts/shots-stage-11.mjs
 */
import fs, { mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { TOTP, Secret } from 'otpauth';
import { createCustomer, createStaff, db } from '../tests/e2e/helpers/db.js';
import { createKey } from '../apps/api/src/reseller/keys.js';
import { saveEndpoint } from '../apps/api/src/reseller/webhooks.js';
import { requestTier } from '../apps/api/src/reseller/tiers.js';

if (process.env.NODE_ENV === 'production') throw new Error('Not for production.');
const base = 'http://127.0.0.1:4100';
const out = 'docs/screenshots/stage-11-extras';
mkdirSync(out, { recursive: true });
const VP = [
  [1440, 900],
  [768, 1024],
  [390, 844],
];
const host = new URL(base).hostname;
const consent = [{ name: 'nine_consent', value: 'essential', domain: host, path: '/' }];

// Test database only: clean pages, rewards switched on for the shots.
await db('banners').update({ status: 'archived' });
await db('site_scripts').del();
const featuresRow = await db('settings').where({ key: 'features' }).first();
const features =
  typeof featuresRow.value === 'string' ? JSON.parse(featuresRow.value) : featuresRow.value;
await db('settings')
  .where({ key: 'features' })
  .update({ value: JSON.stringify({ ...features, loyalty: true }) });

const csvFile = path.join(os.tmpdir(), 'office-staff-airtime.csv');
fs.writeFileSync(
  csvFile,
  [
    'phone,network,amount',
    '08011111111,MTN,1000',
    '08011111111,Airtel,500',
    '08011111111,Glo,1500',
    '0801234,MTN,500',
    '08011111111,9mobile,750',
    '08011111111,Vodafone,200',
  ].join('\n'),
);

// One waiting upgrade request for the admin shots.
await db('tier_requests').del();
const r = await createCustomer();
await db('users').where({ id: r.id }).update({ first_name: 'Ngozi', last_name: 'Umeh' });
await requestTier(db, await db('users').where({ id: r.id }).first(), {
  tier: 'reseller',
  businessName: 'Umeh Telecoms Ltd',
  monthlyVolume: '2m_10m',
  useCase: 'We sell airtime and data in 14 shops across Enugu and want to automate it.',
});

const browser = await chromium.launch();
const settle = (page) =>
  page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.effect?.getTiming().iterations === Infinity || a.playState !== 'running'),
  );
async function signIn(page, who, next) {
  await page.goto(`${base}/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email or phone number').fill(who.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(who.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => u.pathname === next.split('?')[0]);
}

for (const [w, h] of VP) {
  const ctx = async (cookies = consent) => {
    const c = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
    if (cookies.length) await c.addCookies(cookies);
    return c;
  };

  // Visitor: cookie banner, API docs
  const v = await (await ctx([])).newPage();
  await v.goto(base);
  await v.getByRole('region', { name: 'Cookies on The Nine Energy' }).waitFor();
  await settle(v);
  await v.screenshot({ path: `${out}/cookie-banner-${w}.png` });
  const d = await (await ctx()).newPage();
  await d.goto(`${base}/developers`);
  await d.getByRole('heading', { level: 1 }).waitFor();
  await settle(d);
  await d.screenshot({ path: `${out}/api-docs-${w}.png` });

  // Customer: upgrade card, rewards
  const c = await createCustomer({ balance: 640_000 });
  await db('users').where({ id: c.id }).update({ first_name: 'Amaka', last_name: 'Obi' });
  await db('loyalty_points').insert([
    { user_id: c.id, type: 'earn', points: 250, description: 'IKEDC prepaid TXN-8F21C' },
    { user_id: c.id, type: 'earn', points: 40, description: 'MTN data TXN-77A10' },
    {
      user_id: c.id,
      type: 'redeem',
      points: -200,
      value: 10_000,
      description: 'Turned into ₦100.00 wallet credit',
    },
    { user_id: c.id, type: 'earn', points: 160, description: 'DStv Compact TXN-91B02' },
  ]);
  const cp = await (await ctx()).newPage();
  await signIn(cp, c, '/app/settings/developers');
  await cp.getByRole('heading', { level: 1 }).waitFor();
  await settle(cp);
  await cp.screenshot({ path: `${out}/developers-upgrade-${w}.png`, fullPage: true });
  await cp.goto(`${base}/app/rewards`);
  await cp.getByTestId('points-balance').waitFor();
  await settle(cp);
  await cp.screenshot({ path: `${out}/rewards-${w}.png`, fullPage: true });

  // Agent: keys and webhook, bulk purchase
  const a = await createCustomer({ balance: 2_500_000 });
  await db('users')
    .where({ id: a.id })
    .update({ tier: 'agent', first_name: 'Bayo', last_name: 'Adeyemi' });
  const agent = await db('users').where({ id: a.id }).first();
  await createKey(db, agent, {
    name: 'Shop server',
    scopes: ['read', 'purchase'],
    ipAllowlist: ['102.89.34.0/24'],
  });
  await createKey(db, agent, { name: 'Reports', scopes: ['read'] });
  await saveEndpoint(db, agent, { url: 'https://shop.example.com/hooks/nine' });
  const ap = await (await ctx()).newPage();
  await signIn(ap, a, '/app/settings/developers');
  await ap.getByText('Shop server').locator('visible=true').first().waitFor();
  await settle(ap);
  await ap.screenshot({ path: `${out}/developers-agent-${w}.png`, fullPage: true });
  await ap.goto(`${base}/app/bulk`);
  await ap.locator('#bulk-file').setInputFiles(csvFile);
  await settle(ap);
  await ap.screenshot({ path: `${out}/bulk-upload-${w}.png`, fullPage: true });
  await ap.getByRole('button', { name: 'Check rows' }).click();
  await ap.getByRole('heading', { name: 'Bulk airtime' }).waitFor();
  await settle(ap);
  await ap.screenshot({ path: `${out}/bulk-preview-${w}.png`, fullPage: true });
  await ap.getByRole('button', { name: /^Buy \d+ for/ }).click();
  await ap.getByLabel('Transaction PIN').fill('2580');
  await ap.getByRole('button', { name: 'Confirm and buy' }).click();
  await ap.getByText('Finished', { exact: true }).waitFor({ timeout: 30_000 });
  await settle(ap);
  await ap.screenshot({ path: `${out}/bulk-done-${w}.png`, fullPage: true });

  // Admin: upgrade requests, a reseller's API tab
  const s = await createStaff(['admin']);
  await db('users').where({ email: s.email }).update({ first_name: 'Musa', last_name: 'Danjuma' });
  const sp = await (await ctx()).newPage();
  await sp.goto(`${base}/admin/login`);
  await sp.getByLabel('Email or phone number').fill(s.email);
  await sp.getByRole('textbox', { name: 'Password', exact: true }).fill(s.password);
  await sp.getByRole('button', { name: 'Sign in' }).click();
  await sp.getByLabel('Code').fill(new TOTP({ secret: Secret.fromBase32(s.secret) }).generate());
  await sp.getByRole('button', { name: 'Verify and sign in' }).click();
  await sp.waitForURL((u) => u.pathname.startsWith('/admin') && !u.pathname.includes('login'));
  await sp.goto(`${base}/admin/users/upgrades`);
  await sp.getByText('Umeh Telecoms Ltd').locator('visible=true').first().waitFor();
  await settle(sp);
  await sp.screenshot({ path: `${out}/admin-upgrades-${w}.png`, fullPage: true });
  await sp.goto(`${base}/admin/users/${agent.public_id}`);
  await sp.getByRole('tab', { name: 'API' }).click();
  await sp.getByText('Shop server').locator('visible=true').first().waitFor();
  await settle(sp);
  await sp.screenshot({ path: `${out}/admin-user-api-${w}.png`, fullPage: true });
}

await db('settings')
  .where({ key: 'features' })
  .update({ value: JSON.stringify(features) });
await browser.close();
await db.destroy();
fs.rmSync(csvFile, { force: true });
console.log(`saved to ${out}`);
