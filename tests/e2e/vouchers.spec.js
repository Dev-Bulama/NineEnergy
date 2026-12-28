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
  // Joined the same year, but the admin leaves them out.
  const other = await createCustomer();
  await db('users')
    .where({ id: other.id })
    .update({
      first_name: 'Left',
      last_name: 'Out',
      created_at: new Date(`${year}-06-06T12:00:00Z`),
    });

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
  await dialog.getByRole('button', { name: 'Show customers' }).click();
  await expect(dialog.getByTestId('voucher-preview')).toHaveText('2 customers would get it.');
  const customers = dialog.getByRole('list', { name: 'Customers' });
  await expect(customers.getByRole('listitem')).toHaveCount(2);
  await customers.getByLabel('Send to Left Out').uncheck();
  await expect(dialog.getByTestId('voucher-preview')).toHaveText('1 customer would get it.');
  await qualityGates(page);
  await dialog.getByRole('button', { name: 'Send for approval' }).click();
  await expect(dialog).toBeHidden();
  const row = page.getByRole('list', { name: 'Vouchers' }).getByRole('listitem').filter({
    hasText: title,
  });
  await expect(row.getByText('Waiting for approval')).toBeVisible();
  await expect(row.getByText('Another admin must approve it.')).toBeVisible();
  // The title keeps a readable width on a phone (it used to wrap a letter or two per line).
  const box = await row.getByText(title, { exact: true }).boundingBox();
  expect(box.width).toBeGreaterThan(150);
  if (process.env.SHOTS_DIR)
    await page.screenshot({
      path: `${process.env.SHOTS_DIR}/voucher-pending-${info.project.name}.png`,
    });
  await expect(row.getByRole('button', { name: 'Approve' })).toHaveCount(0);

  // Checker: approves it.
  await page.context().clearCookies();
  const checker = await createStaff(['admin']);
  await adminSignIn(page, checker, '/admin/gift-shop?tab=vouchers');
  await row.getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve and send' }).click();
  await expect(row.getByText('0 of 1 claimed')).toBeVisible();
  // Who it went to.
  await row.getByRole('button', { name: `Recipients of ${title}` }).click();
  const report = page.getByRole('dialog', { name: `Recipients: ${title}` });
  await expect(report.getByRole('list', { name: 'Recipients' }).getByRole('listitem')).toHaveCount(
    1,
  );
  await expect(report.getByText(c.email)).toBeVisible();
  await expect(report.getByText('Left Out')).toHaveCount(0);
  await qualityGates(page);
  await page.keyboard.press('Escape');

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
