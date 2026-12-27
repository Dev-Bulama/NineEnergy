import { test, expect } from '@playwright/test';
import { createCustomer, createStaff, db } from './helpers/db.js';
import { adminSignIn, qualityGates } from './helpers/admin.js';

/** A customer withdraws referral earnings; Finance sends it by Paystack Transfer (mock). */
const shots = process.env.SHOTS_DIR;

async function earn(userId, amount) {
  const { postJournal, systemAccountId, ensureWallet } =
    await import('../../apps/api/src/wallet/ledger.js');
  const w = await ensureWallet(db, userId);
  await db.transaction(async (trx) =>
    postJournal(trx, {
      type: 'referral',
      description: 'E2E referral reward',
      sourceType: 'referral_reward',
      sourceId: Date.now() * 1000 + Math.floor(Math.random() * 1000),
      lines: [
        { accountId: w.account_id, amount },
        { accountId: await systemAccountId(trx, 'promotions'), amount: -amount },
      ],
    }),
  );
}

// Switched off by default; this spec covers how it works when the business turns it on.
test.beforeAll(async () => {
  const row = await db('settings').where({ key: 'withdrawals' }).first('value');
  const value = typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
  await db('settings')
    .where({ key: 'withdrawals' })
    .update({ value: JSON.stringify({ ...value, enabled: true }) });
});

test('withdraw earnings to a bank; Finance approves and Paystack pays', async ({ page }, info) => {
  test.setTimeout(120_000);
  const u = await createCustomer({ balance: 1_000_000 });
  await page.goto('/login?next=/app/withdraw');
  await page.getByLabel('Email or phone number').fill(u.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(u.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Withdraw earnings' })).toBeVisible();
  // Money paid in can't be withdrawn.
  await expect(page.getByTestId('withdrawable')).toHaveText('₦0.00');
  await expect(page.getByText(/You need at least ₦1,050.00 in earnings/)).toBeVisible();

  await earn(u.id, 500_000);
  await page.reload();
  await expect(page.getByTestId('withdrawable')).toHaveText('₦4,950.00');
  await page.getByLabel('Bank').selectOption({ label: 'Guaranty Trust Bank' });
  await page.getByLabel('Account number').fill('0123456789');
  await expect(page.getByTestId('account-name')).toHaveText(/ADA OBI TEST/);
  await page.getByLabel('Amount (₦)').fill('3000');
  await expect(page.getByText('₦3,050.00 leaves your wallet, including the fee')).toBeVisible();
  await page.getByLabel('Transaction PIN').fill(u.pin);
  await qualityGates(page);
  if (shots)
    await page.screenshot({ path: `${shots}/withdraw-${info.project.name}.png`, fullPage: true });
  await page.getByRole('button', { name: 'Withdraw ₦3,000.00' }).click();
  await expect(page.getByText('Request sent: ₦3,000.00 to Guaranty Trust Bank')).toBeVisible();
  await expect(page.getByText('Waiting for approval')).toBeVisible();
  await expect(page.getByTestId('withdrawable')).toHaveText('₦1,900.00');

  const fin = await createStaff(['finance']);
  await page.context().clearCookies();
  await adminSignIn(page, fin, '/admin/wallet?tab=withdrawals');
  // A table on wide screens, cards on narrow ones.
  const row = page
    .locator('tr:visible, li:visible')
    .filter({ hasText: u.email })
    .filter({ has: page.getByRole('button', { name: 'Send' }) })
    .last();
  await expect(row).toContainText('₦3,000.00');
  await expect(row).toContainText('0123456789');
  await qualityGates(page);
  if (shots) await page.screenshot({ path: `${shots}/admin-withdrawals-${info.project.name}.png` });
  await row.getByRole('button', { name: 'Send' }).click();
  const dialog = page.getByRole('dialog', { name: 'Send ₦3,000.00 by Paystack?' });
  await dialog.getByRole('button', { name: 'Send now' }).click();
  await expect(page.getByText(/Sent to Paystack/)).toBeVisible();
  // The mock confirms the transfer by webhook.
  await expect
    .poll(async () => (await db('withdrawals').where({ user_id: u.id }).first()).status)
    .toBe('paid');
});

test('the admin dashboard links to the services the platform runs on', async ({ page }, info) => {
  const boss = await createStaff(['super_admin']);
  await adminSignIn(page, boss);
  const links = page.getByRole('region', { name: 'Quick links' }).getByRole('link');
  await expect(links).toHaveCount(6);
  const hp = page.getByRole('link', { name: /hPanel/ });
  await expect(hp).toHaveAttribute('href', 'https://hpanel.hostinger.com');
  await expect(hp).toHaveAttribute('target', '_blank');
  await expect(hp).toHaveAttribute('rel', 'noopener noreferrer');
  await page.getByRole('heading', { name: 'Quick links' }).scrollIntoViewIfNeeded();
  await qualityGates(page);
  if (shots)
    await page
      .getByRole('region', { name: 'Quick links' })
      .screenshot({ path: `${shots}/quick-links-${info.project.name}.png` });

  // Support sees only what it works with: payments (it can view wallets) and live chat.
  const support = await createStaff(['support']);
  await page.context().clearCookies();
  await adminSignIn(page, support);
  await expect(page.getByRole('region', { name: 'Quick links' }).getByRole('link')).toHaveText([
    /Paystack/,
    /Tawk\.to/,
  ]);
});
