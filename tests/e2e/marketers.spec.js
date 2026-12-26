import { test, expect } from '@playwright/test';
import { createCustomer, createStaff, randomUser, db } from './helpers/db.js';
import { adminSignIn, qualityGates } from './helpers/admin.js';

/** A customer who has bought something joins as a marketer; admins see who they signed up. */
const shots = process.env.SHOTS_DIR;

async function signIn(page, u, next) {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email or phone number').fill(u.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(u.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(new RegExp(next));
}

test('customers who have bought join as marketers; admins see who they signed up', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const u = await createCustomer({ balance: 100_000 });
  await signIn(page, u, '/app/marketer');
  await expect(page.getByTestId('marketer-progress')).toHaveText('0 of 1 purchases made');
  await expect(page.getByRole('button', { name: 'Join as a marketer' })).toHaveCount(0);

  // One airtime purchase makes them eligible.
  await page.goto('/app/buy/airtime');
  await page.getByRole('textbox', { name: /^Phone number/ }).fill('08011111111');
  await page.getByRole('radio', { name: '₦200' }).click();
  await page.getByRole('button', { name: 'Pay now' }).click();
  const pin = page.getByRole('dialog', { name: 'Enter your PIN' });
  await pin.getByLabel('Transaction PIN').fill('2580');
  await pin.getByRole('button', { name: 'Confirm payment' }).click();
  await expect(page.getByRole('heading', { name: 'Payment successful' })).toBeVisible();

  await page.goto('/app/marketer');
  await page.getByRole('button', { name: 'Join as a marketer' }).click();
  await expect(
    page
      .getByRole('alert')
      .or(page.locator('[id$="-error"]'))
      .filter({ hasText: 'Choose your state' })
      .first(),
  ).toBeVisible();
  await page.getByLabel('State you work in').selectOption('Kano');
  await page.getByLabel(/share my code honestly/).check();
  await page.getByRole('button', { name: 'Join as a marketer' }).click();
  const code = (await page.getByTestId('marketer-code').textContent()).trim();
  expect(code).toMatch(/^MK[A-Z2-9]{6}$/);
  await qualityGates(page);
  if (shots)
    await page.screenshot({ path: `${shots}/marketer-${info.project.name}.png`, fullPage: true });

  // A new customer signs up with the link.
  await page.context().clearCookies();
  const friend = randomUser();
  await page.goto(`/signup?ref=${code}`);
  await page.getByRole('button', { name: 'Essential only' }).click(); // cookies were cleared
  await page.getByLabel('First name').fill(friend.firstName);
  await page.getByLabel('Last name').fill(friend.lastName);
  await page.getByLabel('Email address').fill(friend.email);
  await page.getByLabel('Phone number').fill(friend.phone);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill('Sup3rSecret!');
  await page.getByLabel(/I agree to the/).check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/(app|verify)/);

  const admin = await createStaff(['admin']);
  await page.context().clearCookies();
  await adminSignIn(page, admin, '/admin/marketers');
  await page.getByRole('textbox', { name: 'Search', exact: true }).fill(code);
  const row = page.locator('tr:visible, li:visible').filter({ hasText: code }).last();
  await expect(row).toContainText(u.email);
  await row.getByRole('link', { name: new RegExp(u.firstName) }).click();
  await expect(page.getByRole('heading', { name: `${u.firstName} ${u.lastName}` })).toBeVisible();
  await expect(page.getByRole('main')).toContainText(friend.email);
  await qualityGates(page);
  if (shots)
    await page.screenshot({
      path: `${shots}/admin-marketer-${info.project.name}.png`,
      fullPage: true,
    });

  await page.getByRole('button', { name: 'Suspend' }).click();
  await expect(page.getByText('New customers can’t sign up with this code.')).toBeVisible();
  const m = await db('marketers').where({ code }).first('status');
  expect(m.status).toBe('suspended');
});
