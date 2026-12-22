import { clearSessionCookies } from './helpers/context.js';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { TOTP, Secret } from 'otpauth';
import { createVerifiedUser, randomUser, db } from './helpers/db.js';

/** Latest code sent to an address (dev/test capture outbox). */
async function codeFor(request, to, template) {
  for (let i = 0; i < 20; i++) {
    const res = await request.get(`/api/v1/dev/outbox?to=${encodeURIComponent(to)}`);
    const msg = (await res.json()).items.find((m) => m.template === template);
    if (msg)
      return template === 'password_reset'
        ? msg.text.match(/(http\S+)/)[1]
        : msg.text.match(/\b(\d{6})\b/)[1];
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`no ${template} for ${to}`);
}
const totp = (secret) =>
  new TOTP({ secret: Secret.fromBase32(secret.replace(/\s/g, '')) }).generate();

async function signIn(page, identifier, password) {
  await page.getByLabel('Email or phone number').fill(identifier);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test.describe('customer account journey', () => {
  // Sign-up verification is off by default; this journey covers a site that turns both on.
  // (Never turned back off here: tests run in parallel. The off case is an API test.)
  test.beforeAll(async () => {
    for (const key of ['auth.requireEmailVerification', 'auth.requirePhoneVerification'])
      await db('settings')
        .insert({ key, value: 'true', is_public: true })
        .onConflict('key')
        .merge(['value']);
  });

  test('sign up, verify email and phone, set a PIN, sign out and back in', async ({
    page,
    request,
  }) => {
    const u = randomUser();
    await page.goto('/');
    if ((page.viewportSize()?.width ?? 0) >= 1024) {
      await page.getByRole('banner').getByRole('link', { name: 'Sign Up' }).click();
    } else {
      await page.goto('/signup'); // the header's Sign Up lives in the drawer below lg
    }
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();

    // Client-side validation
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText('You must accept the Terms and Privacy Policy')).toBeVisible();

    await page.getByLabel('First name').fill(u.firstName);
    await page.getByLabel('Last name').fill(u.lastName);
    await page.getByLabel('Email address').fill(u.email);
    await page.getByLabel('Phone number').fill(u.phone);
    await page.getByRole('textbox', { name: 'Password', exact: true }).fill('Sup3rSecret!');
    await expect(page.getByText('Strong')).toBeVisible();
    await page.getByLabel(/I agree to the/).check();
    await page.getByRole('button', { name: 'Create account' }).click();

    await expect(page).toHaveURL(/\/verify/);
    await expect(page.getByRole('heading', { name: 'Verify your account' })).toBeVisible();
    const tabs = page.getByRole('tablist', { name: 'What to verify' });
    await expect(tabs.getByRole('tab', { name: 'Email' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByLabel('Email code')).toBeVisible();
    // Phone first: the tab switches the form.
    await tabs.getByRole('tab', { name: 'Phone' }).click();
    await expect(tabs.getByRole('tab', { name: 'Phone' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByLabel('SMS code')).toBeVisible();
    await expect(page.getByLabel('Email code')).toBeHidden();
    // Arrow keys move between tabs too.
    await tabs.getByRole('tab', { name: 'Phone' }).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(tabs.getByRole('tab', { name: 'Email' })).toBeFocused();
    await expect(page.getByLabel('Email code')).toBeVisible();
    await tabs.getByRole('tab', { name: 'Phone' }).click();
    const phone = '+234' + u.phone.slice(1);
    await page.getByLabel('SMS code').fill(await codeFor(request, phone, 'verify_phone'));
    await page.getByRole('button', { name: 'Verify phone' }).click();
    // Phone done: ticked, and the email step opens by itself.
    await expect(tabs.getByRole('tab', { name: /Phone/ })).toBeDisabled();
    await page.getByLabel('Email code').fill(await codeFor(request, u.email, 'verify_email'));
    await page.getByRole('button', { name: 'Verify email' }).click();

    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByRole('heading', { name: `Welcome, ${u.firstName}` })).toBeVisible();

    await page.getByRole('link', { name: 'Set PIN' }).click();
    await expect(page).toHaveURL(/settings\/security/);
    await page.locator('#pin').getByRole('button', { name: 'Set PIN' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('New PIN').fill('2580');
    await dialog.getByLabel('Confirm PIN').fill('2580');
    await dialog.getByRole('textbox', { name: 'Account password' }).fill('Sup3rSecret!');
    await dialog.getByRole('button', { name: 'Set PIN' }).click();
    await expect(page.getByText('Transaction PIN set')).toBeVisible();
    await expect(page.locator('#pin').getByText('Set', { exact: true })).toBeVisible();

    // Header shows Dashboard while signed in
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Dashboard' })).toBeVisible();

    await page.goto('/app');
    await page.getByRole('button', { name: /Account menu/ }).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login/);

    await signIn(page, u.phone, 'Sup3rSecret!');
    await expect(page).toHaveURL(/\/app$/);
  });

  test('protected pages send visitors to sign in and back', async ({ page }) => {
    const u = await createVerifiedUser();
    await page.goto('/app/settings/security');
    await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fsettings%2Fsecurity/);
    await signIn(page, u.email, u.password);
    await expect(page).toHaveURL(/\/app\/settings\/security$/);
    await expect(page.getByRole('heading', { name: 'Security', exact: true })).toBeVisible();
  });

  test('wrong password shows a clear error; lockout after 5 tries', async ({ page }) => {
    const u = await createVerifiedUser();
    await page.goto('/login');
    for (let i = 0; i < 4; i++) {
      await signIn(page, u.email, 'not-it-123');
      await expect(
        page.getByRole('alert').filter({ hasText: 'Incorrect email/phone or password.' }),
      ).toBeVisible();
    }
    await signIn(page, u.email, 'not-it-123');
    await expect(page.getByText(/Too many failed attempts/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Reset password' })).toBeVisible();
  });

  test('forgot and reset password', async ({ page, request }) => {
    const u = await createVerifiedUser();
    await page.goto('/login');
    await page.getByRole('link', { name: 'Forgot password?' }).click();
    await page.getByLabel('Email address').fill(u.email);
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

    const link = await codeFor(request, u.email, 'password_reset');
    await page.goto(new URL(link).pathname + new URL(link).search);
    await page.getByRole('textbox', { name: 'New password', exact: true }).fill('Fr3shStart!');
    await page.getByRole('textbox', { name: 'Confirm password' }).fill('Fr3shStart!');
    await page.getByRole('button', { name: 'Update password' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByText('Password updated.')).toBeVisible();
    await signIn(page, u.email, 'Fr3shStart!');
    await expect(page).toHaveURL(/\/app$/);
  });

  test('turn on authenticator 2FA, then sign-in asks for a code', async ({ page }) => {
    const u = await createVerifiedUser();
    await page.goto('/login');
    await signIn(page, u.email, u.password);
    await expect(page).toHaveURL(/\/app$/);
    await page.goto('/app/settings/security');
    await page.getByRole('button', { name: 'Use authenticator app' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByAltText('QR code for your authenticator app')).toBeVisible();
    const secret = await dialog.getByLabel('Setup key').textContent();
    await dialog.getByLabel('6-digit code').fill(totp(secret));
    await dialog.getByRole('button', { name: 'Turn on' }).click();
    await expect(
      dialog.getByRole('list', { name: 'Recovery codes' }).getByRole('listitem'),
    ).toHaveCount(10);
    const recovery = await dialog.getByRole('listitem').first().textContent();
    await dialog.getByRole('button', { name: 'I’ve saved them' }).click();
    await expect(page.locator('#two-factor').getByText('On', { exact: true })).toBeVisible();

    await clearSessionCookies(page.context());
    await page.goto('/login');
    await signIn(page, u.email, u.password);
    await expect(page.getByRole('heading', { name: 'Two-step verification' })).toBeVisible();
    await page.getByLabel('Code').fill('000000');
    await page.getByRole('button', { name: 'Verify and sign in' }).click();
    await expect(page.getByText('That code is incorrect.')).toBeVisible();
    await page.getByRole('button', { name: 'Use a recovery code' }).click();
    await page.getByLabel('Recovery code').fill(recovery);
    await page.getByRole('button', { name: 'Verify and sign in' }).click();
    await expect(page).toHaveURL(/\/app$/);
  });
});

test.describe('admin access', () => {
  test('staff enrol 2FA on first admin sign-in', async ({ page }) => {
    const staff = await createVerifiedUser({ roles: ['support'] });
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/admin\/login/);
    await expect(page.getByRole('heading', { name: 'Admin sign in' })).toBeVisible();
    await signIn(page, staff.email, staff.password);
    await expect(page.getByRole('heading', { name: 'Secure your admin account' })).toBeVisible();
    const secret = await page.getByLabel('Setup key').textContent();
    await page.getByLabel('6-digit code').fill(totp(secret));
    await page.getByRole('button', { name: 'Turn on' }).click();
    await page.getByRole('button', { name: 'I’ve saved them' }).click();
    await expect(page.getByRole('heading', { name: /^Welcome back/ })).toBeVisible();
    // Support staff see only the admin pages their role allows.
    const nav = page.getByRole('navigation', { name: 'Admin' });
    if (await nav.isVisible()) {
      await expect(nav.getByRole('link', { name: 'Support' })).toBeVisible();
      await expect(nav.getByRole('link', { name: 'Settings' })).toHaveCount(0);
    }
  });

  test('customers are refused at the admin sign-in', async ({ page }) => {
    const u = await createVerifiedUser();
    await page.goto('/admin/login');
    await signIn(page, u.email, u.password);
    await expect(page.getByText('This account doesn’t have admin access.')).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/login/);
  });
});

test.describe('auth pages accessibility', () => {
  for (const path of ['/login', '/signup', '/forgot-password', '/admin/login']) {
    test(`${path} has no serious axe violations`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      const serious = results.violations.filter((v) => ['serious', 'critical'].includes(v.impact));
      expect(
        serious,
        JSON.stringify(
          serious.map((v) => [v.id, v.nodes[0]?.target]),
          null,
          1,
        ),
      ).toEqual([]);
    });
  }
});
