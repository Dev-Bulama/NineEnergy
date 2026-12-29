import { test, expect } from '@playwright/test';
import { createCustomer, createStaff, db } from './helpers/db.js';
import { adminSignIn, qualityGates } from './helpers/admin.js';

/**
 * Gold Stars: off by default (it needs approval and published terms). This spec switches it on
 * to cover how it works once the business turns it on.
 */
test.beforeAll(async () => {
  const row = await db('settings').where({ key: 'goldStars' }).first('value');
  const value = row ? (typeof row.value === 'string' ? JSON.parse(row.value) : row.value) : {};
  const on = JSON.stringify({
    minFunding: 100_000,
    ...value,
    enabled: true,
    termsUrl: 'https://example.com/gold-stars-terms',
    permitNumber: 'E2E-PERMIT',
  });
  if (row) await db('settings').where({ key: 'goldStars' }).update({ value: on });
  else await db('settings').insert({ key: 'goldStars', value: on, is_public: false });
});

async function customerSignIn(page, u) {
  await page.goto('/login?next=/app/stars');
  await page.getByLabel('Email or phone number').fill(u.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(u.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Gold Stars' })).toBeVisible();
}

test('stars fill up, the customer enters the draw and an admin runs it', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(120_000);
  const c = await createCustomer();
  await db('star_cards').insert({ user_id: c.id, steps: 7, entries: 0 });

  // Part way: two blue stars, three black.
  await customerSignIn(page, c);
  await expect(page.getByTestId('stars-progress')).toHaveText(
    '7 of 15 steps. 8 more qualifying top-ups to go.',
  );
  await expect(page.getByText('Star 1: Blue')).toBeAttached();
  await expect(page.getByText('Star 5: Black')).toBeAttached();
  await expect(page.getByRole('button', { name: 'Post my entry' })).toBeDisabled();
  await qualityGates(page);
  // The draw itself is run once, on the desktop run (draws are shared by every customer).
  if (info.project.name !== 'desktop') return;

  await db('star_draws').where({ status: 'open' }).update({ status: 'drawn' });
  await db('star_cards').where({ user_id: c.id }).update({ steps: 15 });

  const admin = await createStaff(['admin']);
  // Staff sign in separately (own cookies).
  const staffCtx = await browser.newContext({ baseURL: info.project.use.baseURL });
  const staffPage = await staffCtx.newPage();
  await adminSignIn(staffPage, admin, '/admin/promotions?tab=stars');
  await staffPage.getByRole('button', { name: 'New draw' }).click();
  const dialog = staffPage.getByRole('dialog', { name: 'New draw' });
  await dialog.getByLabel('Title').fill('E2E January draw');
  await dialog.getByLabel('Prize').fill('A 20,000mAh power bank');
  await dialog.getByLabel('Winners').fill('1');
  const close = new Date(Date.now() + 2 * 86_400_000);
  const local = new Date(close.getTime() - close.getTimezoneOffset() * 60_000);
  await dialog.getByLabel('Entries close').fill(local.toISOString().slice(0, 16));
  await qualityGates(staffPage);
  await dialog.getByRole('button', { name: 'Open draw' }).click();
  await expect(dialog).toBeHidden();
  const draw = staffPage.getByRole('list', { name: 'Draws' }).getByRole('listitem').filter({
    hasText: 'E2E January draw',
  });
  await expect(draw.getByText('Open', { exact: true })).toBeVisible();

  // All gold: the customer posts an entry and the stars go back to blank.
  await page.reload();
  await expect(page.getByTestId('stars-progress')).toHaveText('All five stars are gold!');
  await expect(page.getByText('Current draw: E2E January draw')).toBeVisible();
  await page.getByRole('button', { name: 'Post my entry' }).click();
  await expect(page.getByText('You’re in the draw. Your stars start again.')).toBeVisible();
  await expect(page.getByTestId('stars-progress')).toHaveText(
    '0 of 15 steps. 15 more qualifying top-ups to go.',
  );
  await expect(page.getByText('Waiting for the draw')).toBeVisible();

  // Staff see the customer's journey.
  await staffPage.getByLabel('Search customers').fill(c.email);
  await staffPage
    .getByRole('button', { name: new RegExp(c.email) })
    .first()
    .click();
  await expect(staffPage.getByRole('list', { name: 'History' })).toContainText('Posted an entry');
  await staffPage.keyboard.press('Escape');

  // Entries close, then the admin runs the draw.
  await db('star_draws')
    .where({ title: 'E2E January draw', status: 'open' })
    .update({ closes_at: new Date(Date.now() - 60_000) });
  await staffPage.reload();
  await draw.getByRole('button', { name: 'Run draw' }).click();
  await staffPage
    .getByRole('dialog', { name: 'Run this draw?' })
    .getByRole('button', { name: 'Run draw' })
    .click();
  await expect(staffPage.getByText(/^Winners: /)).toBeVisible();
  await expect(draw.getByText('Drawn', { exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByText('You won!')).toBeVisible();
  await staffCtx.close();
});

test('the dashboard shows Gold Stars progress and links to it', async ({ page }) => {
  const c = await createCustomer();
  await db('star_cards').insert({ user_id: c.id, steps: 7, entries: 0 });
  await page.goto('/login?next=/app');
  await page.getByLabel('Email or phone number').fill(c.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(c.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  const card = page.getByTestId('home-gold-stars');
  await expect(card).toContainText(/7 of 15 · 8 more ₦1,000(\.00)?\+ top-ups to the draw/);
  await expect(page.getByTestId('home-star-1-blue')).toBeVisible();
  await expect(page.getByTestId('home-star-5-black')).toBeVisible();
  await qualityGates(page);
  await card.click();
  await expect(page).toHaveURL(/\/app\/stars$/);
  await expect(page.getByTestId('stars-progress')).toHaveText(
    '7 of 15 steps. 8 more qualifying top-ups to go.',
  );
});
