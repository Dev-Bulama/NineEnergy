import { test, expect } from '@playwright/test';
import crypto from 'node:crypto';
import { createCustomer, createStaff, db } from './helpers/db.js';
import { adminSignIn } from './helpers/admin.js';

async function signIn(page, u, next) {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email or phone number').fill(u.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(u.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(new RegExp(`${next}$`));
}

/** A completed purchase record, so the customer is allowed to review (no money moves). */
async function pastPurchase(userId) {
  const service = await db('services').first('id');
  const ref = `E2E${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  await db('transactions').insert({
    reference: ref,
    request_id: ref,
    user_id: userId,
    service_id: service.id,
    beneficiary: '08031234567',
    amount: 10000,
    total: 10000,
    status: 'successful',
  });
}

test.describe.configure({ mode: 'serial' });

test('customer reviews, admin publishes, the website shows it', async ({ page, browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'One full run is enough; layout is covered below.');
  const u = await createCustomer();
  await pastPurchase(u.id);
  await signIn(page, u, '/app/review');
  await page.getByRole('radio', { name: /^4 stars/ }).check({ force: true });
  await page.getByLabel('Title (optional)').fill('Quick and easy');
  await page.getByLabel(/^Your review/).fill('Bought DSTV and it renewed immediately. Great!');
  await page.getByRole('button', { name: 'Submit review' }).click();
  await expect(page.getByText(/We’re checking your review/)).toBeVisible();

  const staff = await createStaff(['content_manager']);
  const ctx = await browser.newContext();
  const admin = await ctx.newPage();
  await adminSignIn(admin, staff, '/admin/content/reviews');
  const card = admin.getByRole('article', { name: `Review by ${u.firstName} ${u.lastName}` });
  await expect(card.getByText('Bought DSTV and it renewed immediately.')).toBeVisible();
  await card.getByRole('button', { name: 'Publish' }).click();
  await expect(admin.getByText('Review published')).toBeVisible();
  await admin.getByRole('tab', { name: 'Published' }).click();
  await card.getByRole('button', { name: 'Reply' }).click();
  await admin.getByRole('dialog').getByLabel('Reply').fill('Thanks for choosing us!');
  await admin.getByRole('button', { name: 'Save reply' }).click();
  await expect(card.getByText('Thanks for choosing us!')).toBeVisible();
  await ctx.close();

  await page.goto('/reviews');
  await expect(page.getByText('Quick and easy')).toBeVisible();
  await expect(page.getByText(`${u.firstName} ${u.lastName.charAt(0)}.`)).toBeVisible();
  await expect(page.getByText('Thanks for choosing us!')).toBeVisible();
  await expect(page.getByText(u.lastName, { exact: true })).toHaveCount(0);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'What our customers say' })).toBeVisible();
  await db('reviews').where({ user_id: u.id }).del();
});

test('reviews page fits the screen and the form waits for a first purchase', async ({ page }) => {
  await page.goto('/reviews');
  await expect(
    page.getByRole('heading', { level: 1, name: 'What our customers say' }),
  ).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);

  const u = await createCustomer();
  await signIn(page, u, '/app/review');
  await expect(
    page.getByText('You can leave a review after your first successful purchase.'),
  ).toBeVisible();
});
