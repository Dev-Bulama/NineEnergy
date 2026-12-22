import { expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { TOTP, Secret } from 'otpauth';

/** Sign in at /admin/login with the staff member's authenticator, then open `next`. */
export async function adminSignIn(page, staff, next = '/admin') {
  await page.goto('/admin/login');
  await page.getByLabel('Email or phone number').fill(staff.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Two-step verification' })).toBeVisible();
  await page
    .getByLabel('Code')
    .fill(new TOTP({ secret: Secret.fromBase32(staff.secret) }).generate());
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
  await expect(page.getByRole('heading', { name: /^Welcome back/ })).toBeVisible();
  if (next !== '/admin') await page.goto(next);
}

/** No horizontal scroll and no serious/critical axe violations (toasts excluded). */
export async function qualityGates(page) {
  // Colours are only meaningful once fades and slide-ins have finished.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.effect?.getTiming().iterations === Infinity || a.playState !== 'running'),
  );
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
