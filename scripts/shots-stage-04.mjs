/**
 * Stage 4 screenshots (wallet), run against the e2e server (mock Paystack on :4199):
 *   node scripts/shots-stage-04.mjs
 */
import { chromium } from '@playwright/test';
import { createVerifiedUser, db } from '../tests/e2e/helpers/db.js';

const base = 'http://127.0.0.1:4100';
const out = 'docs/screenshots/stage-04-wallet';
const VP = [
  [1440, 900],
  [768, 1024],
  [390, 844],
];
const browser = await chromium.launch();
const shot = (page, name, w, full = true) =>
  page.screenshot({ path: `${out}/${name}-${w}.png`, fullPage: full });

for (const [w, h] of VP) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const u = await createVerifiedUser();
  await db('users').where({ email: u.email }).update({ first_name: 'Ada', last_name: 'Okafor' });
  await page.goto(`${base}/login?next=/app/wallet`);
  await page.getByLabel('Email or phone number').fill(u.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(u.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByTestId('wallet-balance').waitFor();
  await page.waitForTimeout(300);
  await shot(page, 'wallet-empty', w);

  // Fund modal
  await page.getByRole('button', { name: 'Fund wallet' }).click();
  const dialog = page.getByRole('dialog', { name: 'Fund wallet' });
  await dialog.getByRole('radio', { name: '₦5,000' }).click();
  await page.waitForTimeout(300);
  await shot(page, 'fund-modal', w, false);
  await dialog.getByRole('radio', { name: 'Other' }).click();
  await dialog.getByLabel('Amount (₦)').fill('50');
  await shot(page, 'fund-modal-validation', w, false);
  await dialog.getByLabel('Amount (₦)').fill('5000');
  await dialog.getByRole('button', { name: /^Pay ₦/ }).click();
  await page.getByRole('button', { name: /^Pay NGN/ }).waitFor();
  await shot(page, 'mock-checkout', w, false);
  await page.getByRole('button', { name: /^Pay NGN/ }).click();
  await page.getByRole('heading', { name: /added to your wallet/ }).waitFor();
  await shot(page, 'callback-success', w, false);

  // A second, cancelled attempt
  await page.goto(`${base}/app/wallet`);
  await page.getByRole('button', { name: 'Fund wallet' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Pay ₦/ })
    .click();
  await page.getByRole('button', { name: 'Cancel payment' }).click();
  await page.getByRole('heading', { name: 'Payment not completed' }).waitFor();
  await shot(page, 'callback-cancelled', w, false);

  // Transfer tab, then virtual account
  await page.goto(`${base}/app/wallet`);
  await page.getByRole('button', { name: 'Fund wallet' }).click();
  await page.getByRole('tab', { name: 'Bank transfer' }).click();
  await shot(page, 'fund-modal-transfer', w, false);
  await page.getByRole('dialog').getByRole('button', { name: 'Get my account number' }).click();
  await page.getByRole('dialog').getByText('Wema Bank').waitFor();
  await page.keyboard.press('Escape');
  await page.reload();
  await page.getByTestId('wallet-balance').waitFor();
  await page.waitForTimeout(300);
  await shot(page, 'wallet-funded', w);

  await page.getByRole('button', { name: 'Hide balance' }).click();
  await shot(page, 'wallet-hidden', w, false);
  await page.getByRole('button', { name: 'Show balance' }).click();
  await ctx.close();
}
await browser.close();
await db.destroy();
