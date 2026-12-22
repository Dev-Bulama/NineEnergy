import { test, expect } from '@playwright/test';
import { createCustomer, db } from './helpers/db.js';
import { qualityGates } from './helpers/admin.js';

/** Stage 11 extras: cookie consent, installable app, rewards. */

test.describe('cookie consent', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('asks once, defaults to nothing optional, and can be reopened', async ({
    page,
    context,
  }) => {
    await page.goto('/');
    const banner = page.getByRole('region', { name: 'Cookies on The Nine Energy' });
    await expect(banner).toBeVisible();
    await qualityGates(page);
    await banner.getByRole('button', { name: 'Essential only' }).click();
    await expect(banner).toBeHidden();
    const cookie = (await context.cookies()).find((c) => c.name === 'nine_consent');
    expect(cookie.value).toBe('essential');

    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(banner).toBeHidden();

    await page.getByRole('button', { name: 'Cookie settings' }).click();
    await expect(banner).toBeVisible();
    await banner.getByRole('button', { name: 'Accept all' }).click();
    await expect(banner).toBeHidden();
    expect((await context.cookies()).find((c) => c.name === 'nine_consent').value).toBe('all');
  });
});

test.describe('installable app', () => {
  test.use({ serviceWorkers: 'allow' });

  test('has a manifest and a service worker that shows an offline page', async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'desktop', 'one browser is enough');
    await page.goto('/');
    const href = await page.locator('link[rel="manifest"]').getAttribute('href');
    const manifest = await (await page.request.get(href)).json();
    expect(manifest).toMatchObject({
      short_name: 'Nine Energy',
      display: 'standalone',
      start_url: '/app?source=pwa',
    });
    expect(manifest.icons.map((i) => i.sizes)).toEqual(
      expect.arrayContaining(['192x192', '512x512']),
    );

    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload(); // now controlled by the worker
    await expect
      .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
      .toBe(true);
    await context.setOffline(true);
    await page.goto('/services').catch(() => {});
    await expect(page.getByRole('heading', { name: 'You’re offline' })).toBeVisible();
    await context.setOffline(false);
  });
});

test('rewards appear when the admin switches loyalty points on', async ({ page }, info) => {
  // The feature switch is site-wide: one project flips it so parallel runs don't race.
  test.skip(info.project.name !== 'desktop', 'site-wide switch');
  const row = await db('settings').where({ key: 'features' }).first();
  const features = typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
  const c = await createCustomer({ balance: 100_000 });
  await db('loyalty_points').insert({
    user_id: c.id,
    type: 'earn',
    points: 450,
    description: 'MTN purchase TXN-E2E',
  });
  await page.goto('/login?next=%2Fapp%2Frewards');
  await page.getByLabel('Email or phone number').fill(c.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(c.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  // Off (the default): no Rewards in the menu, and the page says so.
  await expect(page.getByText('Rewards aren’t available yet')).toBeVisible();

  await db('settings')
    .where({ key: 'features' })
    .update({ value: JSON.stringify({ ...features, loyalty: true }) });
  try {
    await page.reload();
    await expect(page.getByTestId('points-balance')).toHaveText('450', { timeout: 15_000 });
    await qualityGates(page);
    await page.getByLabel('Points to use').fill('400');
    await expect(page.getByText('You’ll get ₦200.00')).toBeVisible();
    await page.getByRole('button', { name: 'Add to wallet' }).click();
    await expect(page.getByTestId('points-balance')).toHaveText('50');
    await expect(page.getByText('Used').first()).toBeVisible();
  } finally {
    await db('settings')
      .where({ key: 'features' })
      .update({ value: JSON.stringify(features) });
  }
});
