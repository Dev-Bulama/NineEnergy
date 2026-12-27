import { newContext } from './helpers/context.js';
import { test, expect } from '@playwright/test';
import { createCustomer, createStaff, db } from './helpers/db.js';
import { adminSignIn, qualityGates } from './helpers/admin.js';

/** Stage 10 (coming-soon mode): gas and oil can't be ordered yet, but people can sign up. */

test('visitors and customers ask to hear about gas & oil, and Operations sees the list', async ({
  browser,
}, info) => {
  test.setTimeout(90_000);
  const tag = `${info.project.name}${Date.now().toString(36)}`;
  const email = `soon.${tag}@example.com`;

  // Visitor: the landing card and the service page say "Coming soon".
  const visitor = await (await newContext(browser)).newPage();
  await visitor.goto('/');
  const services = visitor.getByRole('region', { name: 'Services' });
  // Only live services show at first; gas & oil wait behind "More".
  await expect(services.getByRole('link', { name: /Gas Payment/ })).toHaveCount(0);
  await services.getByRole('button', { name: 'More' }).click();
  await expect(
    services.getByRole('link', { name: /Gas Payment/ }).getByText('Coming soon'),
  ).toBeVisible();
  await expect(services.getByRole('link', { name: /Data Bundles/ })).not.toContainText(
    'Coming soon',
  );

  await visitor.goto('/services/gas');
  await expect(visitor.getByRole('main').getByText('Coming soon').first()).toBeVisible();
  await expect(visitor.getByRole('link', { name: 'Get Started Now' })).toHaveCount(0);
  await visitor.getByRole('link', { name: 'Get notified' }).click();
  await visitor.getByRole('button', { name: 'Notify me' }).click();
  await expect(visitor.getByText('Enter your email address')).toBeVisible();
  await visitor.getByLabel('Email').fill(email);
  await visitor.getByLabel('Phone number (optional)').fill('0803 555 0101');
  await qualityGates(visitor);
  await visitor.getByRole('button', { name: 'Notify me' }).click();
  await expect(visitor.getByText('You’re on the list.')).toBeVisible();
  await qualityGates(visitor);
  const row = await db('waitlist').where({ email, product: 'gas' }).first();
  expect(row.phone).toBe('+2348035550101');

  // Customer: Pay bills has a "Coming soon" section; joining is one tap and remembered.
  const customer = await createCustomer();
  const page = await (await newContext(browser)).newPage();
  await page.goto('/login?next=%2Fapp%2Fservices');
  await page.getByLabel('Email or phone number').fill(customer.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(customer.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  const soon = page.getByRole('list', { name: 'Coming soon' });
  await expect(soon).toBeHidden();
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await expect(soon.getByRole('link')).toHaveCount(3); // gas, oil and NECO PINs
  await qualityGates(page);
  await soon.getByRole('link', { name: /Fuel & oil/ }).click();
  await expect(
    page.getByRole('heading', { name: 'Fuel, diesel & engine oil delivery' }),
  ).toBeVisible();
  await expect(page.getByLabel('Email')).toHaveCount(0); // signed in: no form to fill
  await page.getByRole('button', { name: 'Notify me' }).click();
  await expect(page.getByText('You’re on the list.')).toBeVisible();
  await qualityGates(page);
  await page.reload();
  await expect(page.getByText('You’re on the list.')).toBeVisible();

  // Operations: Admin › Gas & oil lists both, and exports them.
  const ops = await createStaff(['operations']);
  const admin = await (await newContext(browser)).newPage();
  await adminSignIn(admin, ops, '/admin/gas-oil');
  await expect(admin.getByRole('heading', { name: 'Gas & oil', level: 1 })).toBeVisible();
  await expect(admin.getByText(email).locator('visible=true').first()).toBeVisible();
  await admin.getByRole('tab', { name: 'Fuel & oil' }).click();
  await expect(admin.getByText(customer.email).locator('visible=true').first()).toBeVisible();
  await expect(admin.getByText(email)).toHaveCount(0);
  await qualityGates(admin);
  const download = admin.waitForEvent('download');
  await admin.getByRole('button', { name: 'Export CSV' }).click();
  expect((await download).suggestedFilename()).toMatch(/waitlist.*\.csv$/);
});
