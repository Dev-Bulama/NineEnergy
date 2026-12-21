/**
 * Stage 6 screenshots (user dashboard and account screens), run against the e2e server
 * (mock VTpass on :4196, sandbox rules):
 *   node scripts/e2e-server.mjs &  node scripts/shots-stage-06.mjs
 */
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createCustomer, db } from '../tests/e2e/helpers/db.js';

const base = 'http://127.0.0.1:4100';
const out = 'docs/screenshots/stage-06-user';
mkdirSync(out, { recursive: true });
const VP = [
  [1440, 900],
  [768, 1024],
  [390, 844],
];
const browser = await chromium.launch();
const shot = async (page, name, w, full = true) => {
  if (full) await page.evaluate(() => window.scrollTo(0, 0));
  // Let live-notification toasts clear first.
  await page
    .locator('[role="status"]')
    .first()
    .waitFor({ state: 'hidden', timeout: 8000 })
    .catch(() => {});
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/${name}-${w}.png`, fullPage: full });
};
const pay = async (page) => {
  await page.getByRole('button', { name: 'Pay now' }).click();
  const d = page.getByRole('dialog', { name: 'Enter your PIN' });
  await d.getByLabel('Transaction PIN').fill('2580');
  await d.getByRole('button', { name: 'Confirm payment' }).click();
  await page.getByRole('heading', { name: 'Payment successful' }).waitFor();
};

const promo = `NINE${Date.now().toString(36).toUpperCase().slice(-5)}`;
await db('promo_codes').insert({
  code: promo,
  description: '₦50 off airtime',
  value_type: 'flat',
  value: 5_000,
  per_user_limit: 10,
});

for (const [w, h] of VP) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const u = await createCustomer({ balance: 2_500_000 });
  await db('users').where({ email: u.email }).update({ first_name: 'Ada', last_name: 'Okafor' });
  await page.goto(`${base}/login?next=/app`);
  await page.getByLabel('Email or phone number').fill(u.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(u.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByTestId('dashboard-balance').waitFor();
  await shot(page, 'dashboard-empty', w);

  // Airtime with a promo code
  await page.goto(`${base}/app/buy/airtime`);
  await page.getByRole('radio', { name: 'MTN' }).click();
  await page.getByRole('textbox', { name: /^Phone number/ }).fill('08011111111');
  await page.getByRole('radio', { name: '₦1,000' }).click();
  const summary = page.getByLabel('Review and confirm');
  await summary.getByText('₦1,000.00').first().waitFor();
  await shot(page, 'buy-airtime', w);
  await summary.getByRole('button', { name: 'Have a promo code?' }).click();
  await summary.getByLabel('Promo code').fill(promo);
  await summary.getByRole('button', { name: 'Apply' }).click();
  await summary.getByText(`Code ${promo} applied`).waitFor();
  await shot(page, 'buy-airtime-promo', w);
  await pay(page);
  await shot(page, 'receipt-promo', w);

  // Electricity
  await page.goto(`${base}/app/buy/electricity-bill`);
  await page.getByLabel('Electricity company').selectOption('ikeja-electric');
  await page.getByLabel('Meter type').selectOption('prepaid');
  await page.getByRole('textbox', { name: /^Meter number/ }).fill('1111111111111');
  await shot(page, 'buy-electricity', w);
  await page.getByRole('button', { name: 'Check & continue' }).click();
  await page.getByText('TEST METER CUSTOMER').first().waitFor();
  await page.getByRole('radio', { name: '₦5,000' }).click();
  await page.getByLabel('Review and confirm').getByText('₦5,000.00').first().waitFor();
  await shot(page, 'buy-electricity-verified', w);
  await pay(page);

  // Repeat (schedule) modal
  await page.goto(`${base}/app/buy/airtime`);
  await page.getByRole('radio', { name: 'MTN' }).click();
  await page.getByRole('textbox', { name: /^Phone number/ }).fill('08011111111');
  await page.getByRole('radio', { name: '₦500' }).click();
  await page.getByLabel('Review and confirm').getByText('₦500.00').first().waitFor();
  await page.getByRole('button', { name: 'Repeat this automatically' }).click();
  const rd = page.getByRole('dialog', { name: 'Repeat this purchase' });
  await rd.getByLabel('Name (optional)').fill('Mum’s airtime');
  await shot(page, 'schedule-modal', w, false);
  await rd.getByLabel('Transaction PIN').fill('2580');
  await rd.getByRole('button', { name: 'Schedule it' }).click();
  await rd.waitFor({ state: 'hidden' });
  await page.goto(`${base}/app/scheduled`);
  await page.getByText('Mum’s airtime').waitFor();
  await shot(page, 'scheduled', w);

  // Dashboard with activity, notifications
  await page.goto(`${base}/app`);
  await page.getByTestId('dashboard-balance').waitFor();
  await page.waitForLoadState('networkidle');
  await shot(page, 'dashboard', w);
  await page.goto(`${base}/app/notifications`);
  await page.getByRole('heading', { name: 'Notifications', exact: true }).waitFor();
  await page
    .getByRole('main')
    .getByText(/successful/i)
    .first()
    .waitFor();
  await shot(page, 'notifications', w);

  // Support
  await page.goto(`${base}/app/support/new`);
  await page.getByLabel('What’s it about?').selectOption('wallet');
  await page.getByLabel('Subject').fill('Bank transfer not showing');
  await page.getByLabel('Message').fill('I sent ₦2,000 by bank transfer an hour ago.');
  await shot(page, 'support-new', w);
  await page.getByRole('button', { name: 'Send ticket' }).click();
  await page.getByRole('heading', { name: 'Bank transfer not showing' }).waitFor();
  await shot(page, 'support-thread', w);
  await page.goto(`${base}/app/support`);
  await page.getByRole('list', { name: 'Tickets' }).waitFor();
  await shot(page, 'support', w);

  // Referrals and settings
  await page.goto(`${base}/app/referrals`);
  await page.getByTestId('referral-code').waitFor();
  await shot(page, 'referrals', w);
  for (const s of ['profile', 'verification', 'notifications', 'beneficiaries', 'security']) {
    await page.goto(`${base}/app/settings/${s}`);
    await page.locator('main h1').first().waitFor();
    await page.waitForLoadState('networkidle');
    await shot(page, `settings-${s}`, w);
  }

  // Mobile/tablet navigation drawer
  if (w < 1024) {
    await page.goto(`${base}/app`);
    await page.getByRole('button', { name: /menu/i }).first().click();
    await page.getByRole('dialog').waitFor();
    await shot(page, 'nav-drawer', w, false);
  }
  await ctx.close();
}
await browser.close();
await db.destroy();
console.log('done');
