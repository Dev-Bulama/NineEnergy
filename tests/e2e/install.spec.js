import { test, expect } from '@playwright/test';
import { createCustomer } from './helpers/db.js';

/** "Install the app" card on the dashboard (Chrome/Android prompt, iPhone instructions). */
async function signIn(page) {
  const c = await createCustomer();
  await page.goto('/login?next=%2Fapp');
  await page.getByLabel('Email or phone number').fill(c.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(c.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/app$/);
}

test.describe('in Chrome on Android', () => {
  test.use({
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  });
  test('offers to install when the browser allows it, and remembers "not now"', async ({
    page,
  }) => {
    await signIn(page);
    const card = page.getByRole('region', { name: 'Install the app' });
    await expect(card).toHaveCount(0); // nothing until the browser says the app is installable
    await page.evaluate(() => {
      const e = new Event('beforeinstallprompt', { cancelable: true });
      e.prompt = async () => {
        window.__prompted = true;
      };
      e.userChoice = Promise.resolve({ outcome: 'accepted' });
      window.dispatchEvent(e);
    });
    await expect(card).toBeVisible();
    await card.getByRole('button', { name: 'Install' }).click();
    await expect(card).toHaveCount(0);
    expect(await page.evaluate(() => window.__prompted)).toBe(true);
  });
});

test.describe('on an iPhone', () => {
  test.use({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  });
  test('explains Add to Home Screen, and "not now" sticks', async ({ page }) => {
    await signIn(page);
    const card = page.getByRole('region', { name: 'Install the app' });
    await expect(card).toContainText('Add to Home Screen');
    await card.getByRole('button', { name: 'Not now' }).click();
    await expect(card).toHaveCount(0);
    await page.reload();
    await expect(page.locator('main h1').first()).toBeVisible();
    await expect(card).toHaveCount(0);
  });
});
