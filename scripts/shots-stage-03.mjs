/**
 * Stage 3 screenshots of signed-in screens (run against the e2e server):
 *   node scripts/shots-stage-03.mjs
 */
import { chromium } from '@playwright/test';
import { TOTP, Secret } from 'otpauth';
import { createVerifiedUser, db } from '../tests/e2e/helpers/db.js';

const base = 'http://127.0.0.1:4100';
const out = 'docs/screenshots/stage-03-auth';
const VP = [
  [1440, 900],
  [768, 1024],
  [390, 844],
];
const browser = await chromium.launch();

async function signIn(page, email, password, path = '/login') {
  await page.goto(base + path);
  await page.getByLabel('Email or phone number').fill(email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}
const shot = (page, name, w, full = true) =>
  page.screenshot({ path: `${out}/${name}-${w}.png`, fullPage: full });

for (const [w, h] of VP) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  const page = await ctx.newPage();

  // Verify screen (fresh unverified user via signup API in this browser)
  const n = String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
  await page.goto(base + '/signup');
  await page.evaluate(async (n) => {
    await fetch('/api/v1/auth/csrf', { credentials: 'include' });
    const csrf = document.cookie.match(/nine_csrf=([^;]+)/)[1];
    await fetch('/api/v1/auth/signup', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': decodeURIComponent(csrf) },
      body: JSON.stringify({
        firstName: 'Ada',
        lastName: 'Okafor',
        email: `shot${n}@example.com`,
        phone: `080${n}`,
        password: 'Passw0rd!x',
        acceptTerms: true,
      }),
    });
  }, n);
  await page.goto(base + '/verify');
  await page.getByRole('heading', { name: 'Verify your account' }).waitFor();
  await shot(page, 'verify', w);
  await ctx.clearCookies();

  // Customer app + security
  const u = await createVerifiedUser();
  await db('users').where({ email: u.email }).update({ first_name: 'Ada' });
  await signIn(page, u.email, u.password);
  await page.waitForURL(/\/app$/);
  await page.getByRole('heading', { name: /Welcome/ }).waitFor();
  await shot(page, 'app-home', w);
  await page.goto(base + '/app/settings/security');
  await page.getByRole('heading', { name: 'Where you’re signed in' }).waitFor();
  await page.waitForTimeout(400);
  await shot(page, 'security', w);
  await page.getByRole('button', { name: 'Use authenticator app' }).click();
  await page.getByAltText('QR code for your authenticator app').waitFor();
  await page.waitForTimeout(400);
  await shot(page, 'security-totp-setup', w, false);
  const secret = (await page.getByLabel('Setup key').textContent()).replace(/\s/g, '');
  await page
    .getByLabel('6-digit code')
    .fill(new TOTP({ secret: Secret.fromBase32(secret) }).generate());
  await page.getByRole('button', { name: 'Turn on' }).click();
  await page.getByRole('list', { name: 'Recovery codes' }).waitFor();
  await shot(page, 'security-recovery-codes', w, false);
  await page.getByRole('button', { name: 'I’ve saved them' }).click();
  await ctx.clearCookies();

  // Second step at sign-in
  await signIn(page, u.email, u.password);
  await page.getByRole('heading', { name: 'Two-step verification' }).waitFor();
  await shot(page, 'login-2fa', w);
  await ctx.clearCookies();

  // Login error
  await signIn(page, u.email, 'wrong-password-1');
  await page.getByRole('alert').first().waitFor();
  await shot(page, 'login-error', w);
  await ctx.clearCookies();

  // Admin enrolment + console
  const staff = await createVerifiedUser({ roles: ['support'] });
  await signIn(page, staff.email, staff.password, '/admin/login');
  await page.getByRole('heading', { name: 'Secure your admin account' }).waitFor();
  await page.waitForTimeout(400);
  await shot(page, 'admin-enrol-2fa', w);
  const s2 = (await page.getByLabel('Setup key').textContent()).replace(/\s/g, '');
  await page
    .getByLabel('6-digit code')
    .fill(new TOTP({ secret: Secret.fromBase32(s2) }).generate());
  await page.getByRole('button', { name: 'Turn on' }).click();
  await page.getByRole('button', { name: 'I’ve saved them' }).click();
  await page.getByRole('heading', { name: 'Admin console' }).waitFor();
  await shot(page, 'admin-console', w);
  await ctx.close();
  console.log('done', w);
}
await browser.close();
await db.destroy();
