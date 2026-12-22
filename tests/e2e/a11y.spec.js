import { test, expect } from '@playwright/test';
import { createCustomer, createStaff, db } from './helpers/db.js';
import { adminSignIn, qualityGates } from './helpers/admin.js';

/**
 * Stage 12 accessibility pass: every signed-in page, at every viewport, gets the axe check
 * (WCAG 2.1 A/AA, no serious or critical issues), no sideways scroll, and a keyboard pass:
 * the first 30 Tab stops must each show a visible focus indicator.
 */

async function keyboardPass(page) {
  await page.locator('body').click({ position: { x: 1, y: 1 } });
  const missing = [];
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab');
    const r = await page.evaluate(async () => {
      await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      // Inside a date field the last stop is the browser's own calendar button, which draws
      // its own focus ring; the field itself then reports no :focus.
      if (/^(date|datetime-local|time|month)$/.test(el.type) && !el.matches(':focus')) return null;
      const box = el.getBoundingClientRect();
      // A visually hidden input (custom file picker, switch) shows its focus on its label.
      const shown = box.width <= 1 || box.height <= 1 ? el.closest('label') || el : el;
      const s = getComputedStyle(shown);
      const ring =
        (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) ||
        (s.boxShadow && s.boxShadow !== 'none');
      return {
        ring,
        visible: shown.getBoundingClientRect().width > 0,
        name: `${el.tagName.toLowerCase()}[${el.type || ''}#${el.id || ''}.${String(el.className).slice(0, 60)}] "${(el.getAttribute('aria-label') || el.textContent || el.getAttribute('name') || '').trim().slice(0, 40)}"`,
      };
    });
    if (r && r.visible && !r.ring) missing.push(r.name);
  }
  expect([...new Set(missing)], 'focus indicator missing').toEqual([]);
}

async function api(page, method, path, body) {
  const csrf = (await page.context().cookies()).find((c) => c.name === 'nine_csrf')?.value;
  const res = await page.request.fetch(`/api/v1${path}`, {
    method,
    data: body,
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf || '' },
  });
  expect(res.ok(), `${method} ${path}`).toBe(true);
  return res.json();
}

test('every customer page passes the accessibility checks', async ({ page }) => {
  test.setTimeout(240_000);
  const c = await createCustomer({ balance: 900_000 });
  await db('users').where({ id: c.id }).update({ tier: 'agent' });
  await page.goto('/login?next=%2Fapp');
  await page.getByLabel('Email or phone number').fill(c.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(c.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/app$/);

  // Something on every page: an order, a support ticket, a bulk batch.
  const order = await api(page, 'POST', '/purchases', {
    service: 'mtn',
    beneficiary: '08011111111',
    phone: '08011111111',
    amount: 20_000,
    pin: '2580',
  });
  const ticket = await api(page, 'POST', '/support/tickets', {
    subject: 'Token not received',
    category: 'transaction',
    message: 'I bought a token this morning and it has not arrived yet.',
  });
  const batch = await api(page, 'POST', '/bulk/preview', {
    category: 'airtime',
    csv: '08011111111,MTN,100\n0801,MTN,100',
  });

  const pages = [
    '/app',
    '/app/services',
    '/app/buy/airtime',
    '/app/buy/data',
    '/app/buy/electricity-bill',
    '/app/buy/not-a-service',
    '/app/buy/tv-subscription',
    '/app/soon/gas',
    '/app/wallet',
    '/app/transactions',
    `/app/transactions/${order.transaction.reference}`,
    '/app/notifications',
    '/app/scheduled',
    '/app/referrals',
    '/app/review',
    '/app/support',
    '/app/support/new',
    `/app/support/${ticket.ticket?.reference || ticket.reference}`,
    '/app/bulk',
    `/app/bulk/${batch.batch.id}`,
    '/app/settings/profile',
    '/app/settings/security',
    '/app/settings/verification',
    '/app/settings/notifications',
    '/app/settings/beneficiaries',
    '/app/settings/developers',
  ];
  for (const path of pages) {
    await test.step(path, async () => {
      await page.goto(path);
      await expect(page.locator('main h1').first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      await qualityGates(page);
      await keyboardPass(page);
    });
  }
});

test('admin pages not covered elsewhere pass the accessibility checks', async ({ page }) => {
  test.setTimeout(180_000);
  const s = await createStaff(['super_admin']);
  await adminSignIn(page, s);
  for (const path of [
    '/admin',
    '/admin/users',
    '/admin/users/upgrades',
    '/admin/content',
    '/admin/content/site',
    '/admin/content/pages',
    '/admin/content/faqs',
    '/admin/content/careers',
    '/admin/content/reviews',
    '/admin/support/activity',
    '/admin/messages',
    '/admin/content/new',
    '/admin/vtpass/catalogue',
    '/admin/vtpass/imports',
    '/admin/vtpass/reconciliation',
    '/admin/vtpass/settings',
  ]) {
    await test.step(path, async () => {
      await page.goto(path);
      await expect(page.locator('main h1').first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      await qualityGates(page);
      await keyboardPass(page);
    });
  }
});

test('public pages work with the keyboard', async ({ page }) => {
  test.setTimeout(120_000);
  for (const path of [
    '/',
    '/services',
    '/services/electricity',
    '/about',
    '/faqs',
    '/careers',
    '/reviews',
    '/contact',
    '/developers',
    '/login',
    '/signup',
  ]) {
    await test.step(path, async () => {
      await page.goto(path);
      await expect(page.locator('main h1').first()).toBeVisible();
      await keyboardPass(page);
    });
  }
});
