import { test, expect } from '@playwright/test';
import { createCustomer, createStaff, db } from './helpers/db.js';
import { adminSignIn, qualityGates } from './helpers/admin.js';

/** Gift vouchers: one admin sends gift points, another approves, the customer claims them. */
const YEAR = { desktop: 1991, tablet: 1992, mobile: 1993 };

test('an admin sends a voucher, a second approves, the customer claims it', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const year = YEAR[info.project.name] ?? 1994;
  const title = `E2E thank you ${info.project.name}`;
  const c = await createCustomer();
  await db('users')
    .where({ id: c.id })
    .update({ created_at: new Date(`${year}-05-05T12:00:00Z`) });

  // Maker: creates the send.
  const maker = await createStaff(['admin']);
  await adminSignIn(page, maker, '/admin/gift-shop?tab=vouchers');
  await expect(page.getByRole('tab', { name: 'Vouchers' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.getByRole('button', { name: 'Send a voucher' }).click();
  const dialog = page.getByRole('dialog', { name: 'Send a gift voucher' });
  await dialog.getByLabel('Title').fill(title);
  await dialog.getByLabel('Gift points each').fill('500');
  await dialog.getByLabel('Joined from').fill(`${year}-01-01`);
  await dialog.getByLabel('Joined to').fill(`${year}-12-31`);
  await dialog.getByRole('button', { name: 'Count customers' }).click();
  await expect(dialog.getByTestId('voucher-preview')).toHaveText('1 customer would get it.');
  await qualityGates(page);
  await dialog.getByRole('button', { name: 'Send for approval' }).click();
  await expect(dialog).toBeHidden();
  const row = page.getByRole('list', { name: 'Vouchers' }).getByRole('listitem').filter({
    hasText: title,
  });
  await expect(row.getByText('Waiting for approval')).toBeVisible();
  await expect(row.getByText('Another admin must approve it.')).toBeVisible();
  await expect(row.getByRole('button', { name: 'Approve' })).toHaveCount(0);

  // Checker: approves it.
  await page.context().clearCookies();
  const checker = await createStaff(['admin']);
  await adminSignIn(page, checker, '/admin/gift-shop?tab=vouchers');
  await row.getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve and send' }).click();
  await expect(row.getByText('0 of 1 claimed')).toBeVisible();

  // Customer: claims it in the gift shop.
  await page.context().clearCookies();
  await page.goto('/login?next=%2Fapp%2Fgift-shop');
  const consent = page.getByRole('button', { name: 'Essential only' });
  if (await consent.isVisible().catch(() => false)) await consent.click();
  await page.getByLabel('Email or phone number').fill(c.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(c.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Vouchers for you' })).toBeVisible();
  await expect(page.getByTestId('gift-points')).toHaveText('0');
  await qualityGates(page);
  await page.getByRole('button', { name: 'Claim 500 points' }).click();
  await expect(page.getByTestId('gift-points')).toHaveText('500');
  await expect(page.getByRole('heading', { name: 'Vouchers for you' })).toHaveCount(0);
});
