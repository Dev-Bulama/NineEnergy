import { test, expect } from '@playwright/test';
import crypto from 'node:crypto';
import { db, createCustomer } from './helpers/db.js';
import { codeFor } from './helpers/outbox.js';
import { signGoogleToken, TEST_GOOGLE_CLIENT_ID } from '../../apps/api/tests/mocks/google.js';

/**
 * "Continue with Google" against a stand-in for Google's button script: clicking it hands the
 * page an ID token signed with the test key, exactly as Google Identity Services would.
 */
async function fakeGoogle(page, credential) {
  await page.route('https://accounts.google.com/gsi/client', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `window.google = { accounts: { id: {
        initialize(o) { window.__gis = o; },
        renderButton(el) {
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = 'Continue with Google';
          b.onclick = () => window.__gis.callback({ credential: ${JSON.stringify(credential)} });
          el.appendChild(b);
        },
      } } };`,
    }),
  );
}

test.describe.configure({ mode: 'serial' });
let before;
test.beforeAll(async () => {
  before = await db('settings').where({ key: 'auth.google' }).first();
  await db('settings')
    .insert({
      key: 'auth.google',
      value: JSON.stringify({ enabled: true, clientId: TEST_GOOGLE_CLIENT_ID }),
    })
    .onConflict('key')
    .merge();
});
test.afterAll(async () => {
  if (before) await db('settings').where({ key: 'auth.google' }).update({ value: before.value });
  else await db('settings').where({ key: 'auth.google' }).del();
});

test('a new customer signs up with Google and only adds a phone number', async ({
  page,
  request,
}) => {
  const email = `g-${crypto.randomBytes(4).toString('hex')}@gmail.test`;
  await fakeGoogle(
    page,
    await signGoogleToken({ sub: crypto.randomUUID(), email, name: 'Ngozi Eze' }),
  );
  await page.goto('/signup');
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  const dialog = page.getByRole('dialog', { name: 'Finish signing up' });
  await expect(dialog.getByText(email)).toBeVisible();
  await expect(dialog.getByLabel('First name')).toHaveValue('Ngozi');
  const phone = `080${crypto.randomInt(10_000_000, 99_999_999)}`;
  await dialog.getByRole('textbox', { name: /^Phone number/ }).fill(phone);
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Create account' }).click();
  // Google vouches for the email only. When the site requires a verified phone (auth.spec
  // turns that on for the whole run), the phone step comes first; the email step never does.
  const setting = await db('settings').where({ key: 'auth.requirePhoneVerification' }).first();
  if (String(setting?.value) === 'true') {
    await expect(page).toHaveURL(/\/verify/);
    await page
      .getByLabel('SMS code')
      .fill(await codeFor(request, `+234${phone.slice(1)}`, 'verify_phone'));
    await page.getByRole('button', { name: 'Verify phone' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Welcome, Ngozi' })).toBeVisible();
});

test('an existing customer signs in with Google in one click', async ({ page }) => {
  const u = await createCustomer({ balance: 0 });
  await fakeGoogle(page, await signGoogleToken({ sub: crypto.randomUUID(), email: u.email }));
  await page.goto('/login');
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page.getByRole('heading', { name: /^Welcome, / })).toBeVisible();
});

test('the button is hidden when an admin turns Google off', async ({ page }) => {
  await db('settings')
    .where({ key: 'auth.google' })
    .update({ value: JSON.stringify({ enabled: false, clientId: TEST_GOOGLE_CLIENT_ID }) });
  await page.goto('/login');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByTestId('google-button')).toHaveCount(0);
});
