import { test, expect } from '@playwright/test';
import { createStaff, createCustomer } from './helpers/db.js';
import { adminSignIn, qualityGates } from './helpers/admin.js';
import { codeFor } from './helpers/outbox.js';

/**
 * Customers from the old app: an admin imports the exported list, then a customer signs in
 * with their old email, sees "Welcome back", confirms by code and buys as normal.
 */
const shots = process.env.SHOTS_DIR;

test('admin imports the old app’s customers; one confirms and is signed in', async ({
  page,
  browser,
  request,
}, info) => {
  test.setTimeout(120_000);
  const tag = `${info.project.name}${Date.now() % 1e7}`;
  const mail = (n) => `old${n}.${tag}@example.com`;
  const existing = await createCustomer();
  const csv = [
    '"Full Name","Email","Phone","Orders","Wallet Balance","Status"',
    `"Amina Bello","${mail(1)}","+234 5833688888","4","₦2,500","active"`,
    `"Chidi Okafor","${mail(2)}","+234 8031234567","0","₦0","inactive"`,
    `"Already Here","${existing.email}","","2","₦0","active"`,
    `"No Email","not-an-email","","0","₦0","active"`,
  ].join('\r\n');

  const staff = await createStaff(['super_admin']);
  await adminSignIn(page, staff, '/admin/users/import');
  await expect(page.getByRole('heading', { name: 'Import customers' })).toBeVisible();
  await page.getByLabel('Customer list (CSV)').setInputFiles({
    name: `users-${tag}.csv`,
    mimeType: 'text/csv',
    buffer: Buffer.from(csv),
  });
  await expect(page.getByText('checked, nothing added yet')).toBeVisible();
  await expect(page.getByText('Wallet balances are not credited')).toBeVisible();
  await expect(page.getByText('Already registered').first()).toBeVisible();
  await qualityGates(page);
  if (shots)
    await page.screenshot({
      path: `${shots}/admin-import-${info.project.name}.png`,
      fullPage: true,
    });
  await page.getByRole('button', { name: 'Add 2 customers' }).click();
  await expect(
    page.getByText(/2 customers added, active and inactive\. 0 have confirmed/),
  ).toBeVisible({
    timeout: 20_000,
  });

  // The customer comes back and signs in with the old email.
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await p.goto('/login');
  await p.getByLabel('Email or phone number').fill(mail(1));
  await p.getByRole('textbox', { name: 'Password', exact: true }).fill('OldPassw0rd');
  await p.getByRole('button', { name: 'Sign in' }).click();
  await expect(p.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await expect(p.getByText(/more secure platform/)).toBeVisible();
  await expect(p.getByLabel('Email or phone number')).toHaveValue(mail(1));
  await qualityGates(p);
  if (shots) await p.screenshot({ path: `${shots}/welcome-back-${info.project.name}.png` });
  await p.getByRole('button', { name: 'Email me a code' }).click();
  await expect(p.getByRole('heading', { name: 'Confirm it’s you' })).toBeVisible();
  await p.getByLabel('Code').fill(await codeFor(request, mail(1), 'claim_account'));
  // The old phone wasn't a Nigerian mobile, so the page asks for one.
  await p.getByLabel('Phone number').fill(`080${String(Date.now()).slice(-8)}`);
  await p.getByRole('textbox', { name: 'New password', exact: true }).fill('NewPassw0rd');
  await p.getByRole('textbox', { name: 'Confirm password', exact: true }).fill('NewPassw0rd');
  await p.getByRole('checkbox').check();
  await qualityGates(p);
  if (shots)
    await p.screenshot({
      path: `${shots}/welcome-back-code-${info.project.name}.png`,
      fullPage: true,
    });
  await p.getByRole('button', { name: 'Confirm and continue' }).click();
  // Signed in: the dashboard, or first "verify your phone" when the site requires it.
  await expect(p).toHaveURL(/\/(app|verify)/);
  if (p.url().includes('/verify'))
    await expect(p.getByRole('heading', { name: /verify/i }).first()).toBeVisible();
  else await expect(p.getByText(/Amina/).filter({ visible: true }).first()).toBeVisible();
  await ctx.close();

  // A code email that arrived late links straight to the code box, without sending another.
  const late = await browser.newContext();
  const q = await late.newPage();
  await q.goto(`/welcome-back?email=${encodeURIComponent(mail(2))}&code=sent`);
  await expect(q.getByRole('heading', { name: 'Confirm it’s you' })).toBeVisible();
  await expect(q.getByLabel('Code')).toBeVisible();
  await q.goto('/welcome-back');
  await q.getByLabel('Email or phone number').fill(mail(2));
  await q.getByRole('button', { name: 'I already have a code' }).click();
  await expect(q.getByRole('heading', { name: 'Confirm it’s you' })).toBeVisible();
  await qualityGates(q);
  await late.close();

  await page.reload();
  await page
    .getByRole('listitem')
    .filter({ hasText: `users-${tag}.csv` })
    .getByRole('button', { name: 'Open' })
    .click();
  await expect(
    page.getByText(/2 customers added, active and inactive\. 1 have confirmed/),
  ).toBeVisible();
});
