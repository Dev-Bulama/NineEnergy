/**
 * Stage 5 screenshots (VTpass purchases, admin and refund approvals), run against the e2e server
 * (mock VTpass on :4196, sandbox rules):
 *   node scripts/e2e-server.mjs &  node scripts/shots-stage-05.mjs
 */
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { TOTP, Secret } from 'otpauth';
import { createCustomer, createStaff, db } from '../tests/e2e/helpers/db.js';

const base = 'http://127.0.0.1:4100';
const out = 'docs/screenshots/stage-05-vtpass';
mkdirSync(out, { recursive: true });
const VP = [
  [1440, 900],
  [768, 1024],
  [390, 844],
];
const browser = await chromium.launch();
const shot = async (page, name, w, full = true) => {
  if (full) await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(350);
  await page.screenshot({ path: `${out}/${name}-${w}.png`, fullPage: full });
};
const pin = async (page) => {
  await page.getByRole('button', { name: 'Pay now' }).click();
  const d = page.getByRole('dialog', { name: 'Enter your PIN' });
  await d.getByLabel('Transaction PIN').fill('2580');
  return d;
};

for (const [w, h] of VP) {
  // ── Customer ──
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const u = await createCustomer({ balance: 2_500_000 });
  await db('users').where({ email: u.email }).update({ first_name: 'Ada', last_name: 'Okafor' });
  await page.goto(`${base}/login?next=/app/services`);
  await page.getByLabel('Email or phone number').fill(u.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(u.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Pay bills' }).waitFor();
  await shot(page, 'services', w);

  // Airtime
  await page.goto(`${base}/app/buy/airtime`);
  await page.getByRole('radio', { name: 'MTN' }).click();
  await page.getByRole('textbox', { name: /^Phone number/ }).fill('08011111111');
  await page.getByRole('radio', { name: '₦1,000' }).click();
  await page.getByLabel('Review and confirm').getByText('₦1,000.00').first().waitFor();
  await shot(page, 'buy-airtime', w);
  const d = await pin(page);
  await shot(page, 'pin-modal', w, false);
  await d.getByRole('button', { name: 'Confirm payment' }).click();
  await page.getByRole('heading', { name: 'Payment successful' }).waitFor();
  await shot(page, 'receipt-airtime', w);

  // Electricity with token
  await page.goto(`${base}/app/buy/electricity-bill`);
  await page.getByLabel('Electricity company').selectOption('ikeja-electric');
  await page.getByLabel('Meter type').selectOption('prepaid');
  await page.getByRole('textbox', { name: /^Meter number/ }).fill('1111111111111');
  await page.getByRole('button', { name: 'Verify meter' }).click();
  await page.getByText('TEST METER CUSTOMER').first().waitFor();
  await page.getByRole('radio', { name: '₦5,000' }).click();
  await page.getByLabel('Review and confirm').getByText('₦5,000.00').first().waitFor();
  await shot(page, 'buy-electricity-verified', w);
  await (await pin(page)).getByRole('button', { name: 'Confirm payment' }).click();
  await page.getByTestId('token').waitFor();
  await shot(page, 'receipt-electricity-token', w);

  // Data
  await page.goto(`${base}/app/buy/data`);
  await page.getByRole('textbox', { name: /^Phone number/ }).fill('08011111111');
  await page.getByLabel('Data plan').selectOption({ index: 3 });
  await shot(page, 'buy-data', w);

  // TV renew
  await page.goto(`${base}/app/buy/tv-subscription`);
  await page.getByRole('radio', { name: 'DStv' }).click();
  await page.getByRole('textbox', { name: /^Smartcard/ }).fill('1212121212');
  await page.getByLabel('What do you want to do?').selectOption('renew');
  await page.getByRole('button', { name: 'Verify card' }).click();
  await page.getByText('TEST DECODER').first().waitFor();
  await shot(page, 'buy-tv-renew', w);
  await (await pin(page)).getByRole('button', { name: 'Confirm payment' }).click();
  await page.getByRole('heading', { name: 'Payment successful' }).waitFor();

  // Failure → auto-refund
  await page.goto(`${base}/app/buy/airtime`);
  await page.getByRole('textbox', { name: /^Phone number/ }).fill('08099999999');
  await page.getByRole('radio', { name: '₦200' }).click();
  await page.getByLabel('Review and confirm').getByText('₦200.00').first().waitFor();
  await (await pin(page)).getByRole('button', { name: 'Confirm payment' }).click();
  await page.getByRole('heading', { name: 'Payment failed' }).waitFor();
  await shot(page, 'receipt-failed-refunded', w);

  await page.goto(`${base}/app/transactions`);
  await page.getByText('08099999999').locator('visible=true').first().waitFor();
  await shot(page, 'transactions', w);
  await ctx.close();

  // ── Admin ──
  const actx = await browser.newContext({
    viewport: { width: w, height: h },
    deviceScaleFactor: 2,
  });
  const a = await actx.newPage();
  const staff = await createStaff(['super_admin']);
  await db('users')
    .where({ email: staff.email })
    .update({ first_name: 'Tunde', last_name: 'Bello' });
  await a.goto(`${base}/admin/login`);
  await a.getByLabel('Email or phone number').fill(staff.email);
  await a.getByRole('textbox', { name: 'Password', exact: true }).fill(staff.password);
  await a.getByRole('button', { name: 'Sign in' }).click();
  await a.getByLabel('Code').fill(new TOTP({ secret: Secret.fromBase32(staff.secret) }).generate());
  await a.getByRole('button', { name: 'Verify and sign in' }).click();
  await a.getByRole('heading', { name: 'Admin console' }).waitFor();

  await a.goto(`${base}/admin/vtpass`);
  await a.getByRole('button', { name: 'Refresh' }).click();
  await a.getByText('Updated').first().waitFor();
  await shot(a, 'admin-overview', w);

  await a.goto(`${base}/admin/vtpass/settings`);
  await a.getByRole('button', { name: 'Test connection' }).click();
  await a.getByText(/categories ·/).waitFor();
  await shot(a, 'admin-connection', w);

  await a.goto(`${base}/admin/vtpass/catalogue`);
  await a.getByRole('button', { name: 'Import from VTpass' }).click();
  await a.getByRole('dialog', { name: 'Review VTpass changes' }).waitFor();
  await shot(a, 'admin-catalogue-import-diff', w, false);
  await a.keyboard.press('Escape');
  await a.getByRole('button', { name: / mtn-data · / }).click();
  await shot(a, 'admin-catalogue', w);

  await a.goto(`${base}/admin/vtpass/imports`);
  const csv = [
    'Transaction ID,Request ID,Product,Phone,Amount,Commission,Total Amount,Status,Date',
    `SHOT-${w}-1,202612211300shot${w}a,MTN Airtime VTU,08055555555,500,15,485,Delivered,21/12/2026 13:00`,
    `SHOT-${w}-2,202612211301shot${w}b,Ikeja Electric Payment - IKEDC,1111111111111,"5,000",40,4960,Delivered,21/12/2026 13:01`,
    `SHOT-${w}-3,,MTN Airtime VTU,08011111111,abc,0,0,Delivered,21/12/2026 13:02`,
  ].join('\n');
  await a.locator('#vt-file').setInputFiles({
    name: 'vtpass-export.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv),
  });
  await a.getByText(/3 rows ·/).waitFor();
  await shot(a, 'admin-import-preview', w);
  await a.getByRole('button', { name: /^Import \d+ rows$/ }).click();
  await a.getByText('Import complete').waitFor();

  await a.goto(`${base}/admin/vtpass/reconciliation`);
  await a.getByRole('tab', { name: /VTpass only/ }).click();
  await a.getByText(`SHOT-${w}-1`).locator('visible=true').first().waitFor();
  await shot(a, 'admin-reconciliation', w);

  // Start each viewport with an empty approval queue.
  await db('refund_requests')
    .where({ status: 'pending' })
    .update({ status: 'rejected', pending_key: null, decision_note: 'Screenshot reset' });
  // Maker-checker refunds: make two of the customer's orders disagree with VTpass.
  const custId = (await db('users').where({ email: u.email }).first('id')).id;
  const orders = await db('transactions')
    .where({ user_id: custId, status: 'successful' })
    .orderBy('id')
    .limit(2);
  await db('vtpass_transactions')
    .whereIn(
      'matched_transaction_id',
      orders.map((o) => o.id),
    )
    .update({ status: 'failed' });
  await a.getByRole('tab', { name: /Status mismatch/ }).click();
  await a
    .locator('tr, li', { hasText: orders[0].reference })
    .locator('visible=true')
    .first()
    .getByRole('button', { name: 'Request refund' })
    .click();
  const ask = a.getByRole('dialog', { name: 'Request a refund' });
  await ask.getByLabel('Note (required)').fill('VTpass shows failed');
  await shot(a, 'admin-refund-request', w, false);
  await ask.getByRole('button', { name: 'Request refund' }).click();
  await ask.waitFor({ state: 'hidden' });
  // A request raised by a colleague, which this approver can decide.
  const colleague = await createStaff(['finance']);
  const colleagueId = (await db('users').where({ email: colleague.email }).first('id')).id;
  await db('refund_requests').insert({
    transaction_id: orders[1].id,
    amount: orders[1].total,
    note: 'Customer reports no token; VTpass shows failed',
    status: 'pending',
    pending_key: orders[1].id,
    requested_by: colleagueId,
  });
  await a.getByText(/Refund requested/).waitFor({ state: 'hidden', timeout: 15_000 });
  await a.getByRole('tab', { name: /Refund approvals/ }).click();
  await a
    .getByText('Your request: another approver must decide')
    .locator('visible=true')
    .first()
    .waitFor();
  await shot(a, 'admin-refund-approvals', w);
  await a
    .locator('tr, li', { hasText: orders[1].reference })
    .locator('visible=true')
    .first()
    .getByRole('button', { name: 'Approve refund' })
    .click();
  await a.getByRole('dialog', { name: 'Approve refund' }).waitFor();
  await shot(a, 'admin-refund-approve', w, false);
  await actx.close();
}
await browser.close();
await db.destroy();
