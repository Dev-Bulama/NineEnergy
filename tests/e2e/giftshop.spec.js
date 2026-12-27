import { test, expect } from '@playwright/test';
import { createCustomer, createStaff, db } from './helpers/db.js';
import { adminSignIn, qualityGates } from './helpers/admin.js';

/** Admin adds gifts; a customer with points claims them; admin sends and ships them. */
const shots = process.env.SHOTS_DIR;

async function signIn(page, u, next) {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  const consent = page.getByRole('button', { name: 'Essential only' });
  if (await consent.isVisible().catch(() => false)) await consent.click();
  await page.getByLabel('Email or phone number').fill(u.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(u.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(new RegExp(next));
}

/** Give a customer points as if they had made purchases. */
async function givePoints(userId, n) {
  const base = Date.now() * 100;
  await db('gift_points').insert(
    Array.from({ length: n }, (_, i) => ({
      user_id: userId,
      points: 1,
      reason: 'adjust',
      source_type: 'test',
      source_id: base + i,
    })),
  );
}

test('gift shop: admin adds gifts, customer claims, admin sends airtime and ships a power bank', async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  const tag = String(Date.now()).slice(-6);
  const airtimeName = `₦100 airtime ${tag}`;
  const bankName = `Power bank ${tag}`;

  // Admin adds an airtime gift and a power bank.
  const admin = await createStaff(['admin']);
  await adminSignIn(page, admin, '/admin/gift-shop');
  await page.getByRole('tab', { name: 'Gifts' }).click();
  await page.getByRole('button', { name: 'Add a gift' }).click();
  let dialog = page.getByRole('dialog', { name: 'Add a gift' });
  await dialog.getByLabel('Name').fill(airtimeName);
  await dialog.getByLabel('Points needed').fill('2');
  await dialog.getByLabel('Network').selectOption('mtn');
  await dialog.getByLabel('Airtime amount (₦)').fill('100');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Add a gift' }).click();
  dialog = page.getByRole('dialog', { name: 'Add a gift' });
  await dialog.getByLabel('Type of gift').selectOption('physical');
  await dialog.getByLabel('Name').fill(bankName);
  await dialog.getByLabel('Points needed').fill('3');
  await dialog.getByLabel('Stock (optional)').fill('5');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('list', { name: 'Gifts' })).toContainText(bankName);
  // Keep the admin session (signing in again within 30 s would reuse the 2FA code).
  const adminCookies = await page.context().cookies();

  // A customer with 5 points claims both.
  const u = await createCustomer({ balance: 0 });
  await givePoints(u.id, 5);
  await page.context().clearCookies();
  await signIn(page, u, '/app/gift-shop');
  await expect(page.getByTestId('gift-points')).toHaveText('5');
  await page.getByRole('button', { name: `Claim ${airtimeName}` }).click();
  dialog = page.getByRole('dialog', { name: `Claim ${airtimeName}` });
  await dialog.getByLabel('Phone number to receive it').fill('08011111111');
  await dialog.getByRole('button', { name: 'Claim gift' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('gift-points')).toHaveText('3');

  await page.getByRole('button', { name: `Claim ${bankName}` }).click();
  dialog = page.getByRole('dialog', { name: `Claim ${bankName}` });
  // Collected at the office: no delivery address.
  await expect(dialog.getByText('Collect it at our office')).toBeVisible();
  await expect(dialog.getByLabel('Delivery address')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Claim gift' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('gift-points')).toHaveText('0');
  await expect(page.getByRole('main')).toContainText('Waiting for approval');
  await qualityGates(page);
  if (shots)
    await page.screenshot({ path: `${shots}/giftshop-${info.project.name}.png`, fullPage: true });

  // Admin approves the airtime and ships the power bank.
  await page.context().clearCookies();
  await page.context().addCookies(adminCookies);
  await page.goto('/admin/gift-shop');
  await page.getByRole('textbox', { name: 'Search', exact: true }).fill(u.email);
  const airtimeRow = page.locator('tr:visible, li:visible').filter({ hasText: airtimeName }).last();
  await airtimeRow.getByRole('button', { name: 'Approve & send' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve and send' }).click();
  await expect(page.getByText('Gift sent')).toBeVisible();

  const bankRow = page.locator('tr:visible, li:visible').filter({ hasText: bankName }).last();
  await bankRow.getByRole('button', { name: 'Ready to collect' }).click();
  await page
    .getByRole('dialog')
    .getByLabel(/Note for the customer/)
    .fill('Ask for Ada at the front desk');
  await page.getByRole('dialog').getByRole('button', { name: 'Ready to collect' }).click();
  await expect(page.getByText('Customer told to collect it')).toBeVisible();
  await qualityGates(page);
  if (shots)
    await page.screenshot({
      path: `${shots}/admin-giftshop-${info.project.name}.png`,
      fullPage: true,
    });

  const rows = await db('gift_redemptions')
    .where({ user_id: u.id })
    .orderBy('id')
    .select('status', 'kind');
  expect(rows).toEqual([
    { status: 'delivered', kind: 'airtime' },
    { status: 'shipped', kind: 'physical' },
  ]);
});

test('anyone can browse the gift shop; claiming needs signing in', async ({ page }) => {
  await page.goto('/');
  const consent = page.getByRole('button', { name: 'Essential only' });
  if (await consent.isVisible().catch(() => false)) await consent.click();
  await page.getByRole('link', { name: 'Gift shop' }).first().click();
  await expect(page).toHaveURL(/\/gift-shop$/);
  await expect(page.getByRole('heading', { name: 'Buy, earn points, get gifts' })).toBeVisible();
  await qualityGates(page);
  const claim = page.getByRole('link', { name: /^Sign in to claim/ }).first();
  if (await claim.count()) {
    await claim.click();
    await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fgift-shop/);
  }
});
