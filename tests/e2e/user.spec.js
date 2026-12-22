import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createCustomer, db } from './helpers/db.js';

/** Stage 6: the signed-in customer's screens, against the mock VTpass (sandbox rules). */
async function signIn(page, u, next = '/app') {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email or phone number').fill(u.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(u.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(new RegExp(`${next.replace(/[?]/g, '\\?')}$`));
}

async function qualityGates(page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const results = await new AxeBuilder({ page })
    .exclude('[role="status"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    results.violations
      .filter((v) => ['serious', 'critical'].includes(v.impact))
      .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
}

async function fillAirtime(page) {
  await page.getByRole('textbox', { name: /^Phone number/ }).fill('08011111111');
  await page.getByRole('radio', { name: 'MTN' }).click();
  await page.getByRole('radio', { name: '₦500' }).click();
}

test.describe('user dashboard', () => {
  test('dashboard shows the balance; promo code on airtime; receipt and notifications', async ({
    page,
  }) => {
    const u = await createCustomer({ balance: 1_000_000 });
    const code = `E2E${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 1e3)}`;
    await db('promo_codes').insert({
      code,
      description: '₦50 off',
      value_type: 'flat',
      value: 5_000,
      min_amount: 0,
      per_user_limit: 1,
    });
    await signIn(page, u);
    await expect(page.getByRole('heading', { name: `Welcome, ${u.firstName}` })).toBeVisible();
    await expect(page.getByTestId('dashboard-balance')).toContainText('₦10,000.00');
    await expect(page.getByRole('heading', { name: 'Quick actions' })).toBeVisible();
    await qualityGates(page);

    await page.goto('/app/buy/airtime');
    await fillAirtime(page);
    const summary = page.getByLabel('Review and confirm');
    await expect(summary).toContainText('₦500.00');
    await summary.getByRole('button', { name: 'Have a promo code?' }).click();
    await summary.getByLabel('Promo code').fill('NOPE123');
    await summary.getByRole('button', { name: 'Apply' }).click();
    await expect(summary.getByRole('alert')).toBeVisible();
    await summary.getByLabel('Promo code').fill(code.toLowerCase());
    await summary.getByRole('button', { name: 'Apply' }).click();
    await expect(summary).toContainText(`Code ${code} applied`);
    await expect(summary).toContainText('₦450.00');
    await qualityGates(page);

    await page.getByRole('button', { name: 'Pay now' }).click();
    const dialog = page.getByRole('dialog', { name: 'Enter your PIN' });
    await dialog.getByLabel('Transaction PIN').fill(u.pin);
    await dialog.getByRole('button', { name: 'Confirm payment' }).click();
    await expect(page.getByRole('heading', { name: 'Payment successful' })).toBeVisible();
    await expect(page.getByText('Promo code', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Report an issue' })).toBeVisible();

    await page.goto('/app/notifications');
    await expect(page.getByRole('heading', { name: 'Notifications', exact: true })).toBeVisible();
    await expect(
      page
        .getByRole('main')
        .getByText(/successful/i)
        .first(),
    ).toBeVisible();
    await qualityGates(page);
    await page.getByRole('button', { name: 'Mark all as read' }).click();
    await expect(page.getByRole('button', { name: 'Mark all as read' })).toBeDisabled();
  });

  test('repeat a purchase, then pause, resume and cancel the schedule', async ({ page }) => {
    const u = await createCustomer({ balance: 500_000 });
    await signIn(page, u, '/app/scheduled');
    await expect(page.getByRole('heading', { name: 'Nothing scheduled yet' })).toBeVisible();
    await qualityGates(page);

    await page.goto('/app/buy/airtime');
    await fillAirtime(page);
    await page.getByRole('button', { name: 'Repeat this automatically' }).click();
    const dialog = page.getByRole('dialog', { name: 'Repeat this purchase' });
    await dialog.getByLabel('How often').selectOption('weekly');
    await dialog.getByLabel('Day', { exact: true }).selectOption('5');
    await dialog.getByLabel('Name (optional)').fill('Mum’s airtime');
    await dialog.getByLabel('Transaction PIN').fill('0000');
    await dialog.getByRole('button', { name: 'Schedule it' }).click();
    await expect(dialog.getByText('Incorrect PIN.')).toBeVisible();
    await dialog.getByLabel('Transaction PIN').fill(u.pin);
    await dialog.getByRole('button', { name: 'Schedule it' }).click();
    await expect(dialog).toBeHidden();

    await page.goto('/app/scheduled');
    const item = page.getByRole('list', { name: 'Schedules' }).getByRole('listitem');
    await expect(item).toContainText('Mum’s airtime');
    await expect(item).toContainText('Every Friday at 09:00');
    await qualityGates(page);
    await item.getByRole('button', { name: /^Pause/ }).click();
    await expect(item).toContainText('Paused');
    await item.getByRole('button', { name: /^Resume/ }).click();
    await expect(item).toContainText('Active');
    await item.getByRole('button', { name: /^Cancel/ }).click();
    await page.getByRole('button', { name: 'Cancel schedule' }).click();
    await expect(page.getByRole('heading', { name: 'Nothing scheduled yet' })).toBeVisible();
  });

  test('open a support ticket with an attachment, reply and close it', async ({ page }) => {
    const u = await createCustomer();
    await signIn(page, u, '/app/support');
    await expect(page.getByRole('heading', { name: 'No tickets yet' })).toBeVisible();
    await qualityGates(page);
    await page.getByRole('main').getByRole('link', { name: 'New ticket' }).click();
    await page.getByLabel('What’s it about?').selectOption('wallet');
    await page.getByLabel('Subject').fill('Transfer not showing');
    await page.getByRole('button', { name: 'Send ticket' }).click();
    await expect(page.getByText('Tell us a little more (10+ characters)')).toBeVisible();
    await page.getByLabel('Message').fill('I sent ₦2,000 by bank transfer an hour ago.');
    // A 1×1 PNG.
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
      'base64',
    );
    await page
      .getByTestId('attachment-input')
      .setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: png });
    await expect(page.getByRole('list', { name: 'Attachments' })).toContainText('receipt.png');
    await qualityGates(page);
    await page.getByRole('button', { name: 'Send ticket' }).click();

    await expect(page.getByRole('heading', { name: 'Transfer not showing' })).toBeVisible();
    await expect(page.getByText('Waiting for us')).toBeVisible();
    await expect(page.getByRole('link', { name: 'receipt.png' })).toBeVisible();
    await page.getByLabel('Reply').fill('Here is the session ID: 000123.');
    await page.getByRole('button', { name: 'Send reply' }).click();
    await expect(page.getByText('Here is the session ID: 000123.')).toBeVisible();
    await qualityGates(page);
    await page.getByRole('button', { name: 'Close ticket' }).click();
    await expect(page.getByText('This ticket is closed.')).toBeVisible();

    await page.goto('/app/support');
    await expect(page.getByRole('list', { name: 'Tickets' })).toContainText('Transfer not showing');
  });

  test('referrals show the code and share link', async ({ page }) => {
    const u = await createCustomer();
    const { referral_code: code } = await db('users').where({ id: u.id }).first('referral_code');
    await signIn(page, u, '/app/referrals');
    await expect(page.getByRole('heading', { name: 'Refer & earn' })).toBeVisible();
    await expect(page.getByTestId('referral-code')).toHaveText(code);
    await expect(page.getByText(`/signup?ref=${code}`)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'No rewards yet' })).toBeVisible();
    await qualityGates(page);
  });

  test('settings: profile, verification, notification preferences and saved numbers', async ({
    page,
  }) => {
    const u = await createCustomer();
    await signIn(page, u, '/app/settings/profile');
    await expect(page.getByRole('heading', { name: 'Profile', exact: true })).toBeVisible();
    await qualityGates(page);
    await page.getByLabel('City').fill('Ikeja');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Profile saved.')).toBeVisible();

    await page
      .getByRole('navigation', { name: 'Settings' })
      .getByRole('link', {
        name: 'Verification & limits',
      })
      .click();
    await expect(page.getByRole('heading', { name: 'Verification & limits' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Account tiers' })).toBeVisible();
    await qualityGates(page);
    // The sandbox ID belongs to someone else, so the names don't match.
    await page.getByLabel('BVN', { exact: true }).fill('22222222223');
    await page.getByLabel('Date of birth').fill('1990-01-01');
    await page.getByRole('button', { name: 'Verify' }).click();
    await expect(page.getByRole('main').getByRole('alert').first()).toBeVisible();

    await page.goto('/app/settings/notifications');
    await expect(page.getByRole('heading', { name: 'Notifications', exact: true })).toBeVisible();
    await qualityGates(page);

    await page.goto('/app/settings/beneficiaries');
    await expect(page.getByRole('heading', { name: 'Saved numbers' })).toBeVisible();
    await qualityGates(page);

    // Security moved under settings; /app/settings goes to the profile.
    await page.goto('/app/settings');
    await expect(page).toHaveURL(/\/app\/settings\/profile$/);
  });
});
