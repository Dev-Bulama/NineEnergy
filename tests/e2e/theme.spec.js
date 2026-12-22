import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createCustomer, createStaff, db } from './helpers/db.js';
import { adminSignIn } from './helpers/admin.js';
import { newContext } from './helpers/context.js';

/** Text contrast must hold in the light theme too (the a11y spec covers dark). */
async function contrast(page) {
  const r = await new AxeBuilder({ page })
    .exclude('[role="status"]')
    .withRules(['color-contrast'])
    .analyze();
  expect(r.violations.flatMap((v) => v.nodes.map((n) => n.target.join(' ')))).toEqual([]);
}

test('customers see their ID and can switch the site to a light theme, kept on this device', async ({
  page,
}) => {
  const u = await createCustomer({ balance: 500_000 });
  await page.goto('/login?next=%2Fapp');
  await page.getByLabel('Email or phone number').fill(u.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(u.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  const { customer_id: cid } = await db('users').where({ id: u.id }).first('customer_id');
  await expect(page.getByTestId('customer-id')).toHaveText(cid);
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'light');

  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(244, 243, 239)');
  await page.waitForTimeout(300);
  await contrast(page);
  for (const path of ['/app/buy/airtime', '/app/wallet', '/app/settings']) {
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.waitForTimeout(300);
    await contrast(page);
  }
  // The website follows the same choice, and has its own switch.
  await page.goto('/faqs');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.waitForTimeout(300);
  await contrast(page);
  await page.goto('/app');
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'light');
});

test('an admin gives a user a staff role from the user page', async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'one viewport is enough for the role flow');
  const u = await createCustomer({ balance: 0 });
  const staff = await createStaff(['super_admin']);
  const admin = await (await newContext(browser)).newPage();
  await adminSignIn(admin, staff, '/admin/users');
  const { public_id: id, customer_id: cid } = await db('users')
    .where({ id: u.id })
    .first('public_id', 'customer_id');
  await admin.getByLabel('Search').fill(cid);
  await expect(admin.getByRole('link', { name: new RegExp(cid) })).toBeVisible();
  await admin.goto(`/admin/users/${id}`);
  await expect(admin.getByText(cid)).toBeVisible();
  await admin.getByRole('button', { name: 'Roles' }).click();
  const dialog = admin.getByRole('dialog', { name: /^Roles for / });
  await dialog.getByRole('checkbox', { name: /^Support/ }).check();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(admin.getByText(/Roles updated for/)).toBeVisible();
  const roles = await db('user_roles as ur')
    .join('roles as r', 'r.id', 'ur.role_id')
    .where('ur.user_id', u.id)
    .pluck('r.name');
  expect(roles.sort()).toEqual(['customer', 'support']);
});

test('visitors can switch the website to light mode before signing in', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.goto('/login');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'Switch to dark mode' }).first().click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'light');
});
