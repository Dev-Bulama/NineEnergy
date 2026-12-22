import { newContext } from './helpers/context.js';
import { test, expect } from '@playwright/test';
import { createCustomer, createStaff, db } from './helpers/db.js';
import { adminSignIn, qualityGates } from './helpers/admin.js';

/**
 * Stage 9: a Super Admin pastes a chatbot script; it runs on the pages it's switched on for,
 * under a security policy that allows exactly it, and never on sign-in, payment or PIN pages.
 */

const MARK = 'e2e-chat';
const CODE = `<script>document.documentElement.dataset.e2eChat = "on";</script>`;

/** Records what the page's security policy blocked (init scripts aren't subject to it). */
async function watchPolicy(page) {
  await page.addInitScript(() => {
    window.__blocked = [];
    document.addEventListener('securitypolicyviolation', (e) =>
      window.__blocked.push(`${e.effectiveDirective} ${e.blockedURI}`),
    );
  });
}
/** Is the test chatbot running on this page? ('navigating' while the page reloads.) */
const chatOn = (page) =>
  page.evaluate(() => document.documentElement.dataset.e2eChat || 'off').catch(() => 'navigating');
const blocked = (page) => page.evaluate(() => window.__blocked);

test.afterAll(async () => {
  await db('site_scripts').where('name', 'like', `${MARK}%`).del();
});

test('a pasted chatbot runs where it is switched on, and never on PIN or payment pages', async ({
  browser,
}, info) => {
  // Scripts are site-wide, so this runs once (desktop) and keeps the script live only briefly.
  test.skip(info.project.name !== 'desktop', 'site-wide state: desktop only');
  test.setTimeout(120_000);
  const name = `${MARK} ${Date.now() % 1e6}`;
  const staff = await createStaff(['super_admin']);
  const admin = await (await newContext(browser)).newPage();
  await adminSignIn(admin, staff, '/admin/settings/scripts');
  await expect(admin.getByRole('heading', { name: 'Scripts', exact: true })).toBeVisible();
  await qualityGates(admin);

  await admin.getByRole('button', { name: 'Add a script' }).click();
  const form = admin.getByRole('dialog', { name: 'Add a script' });
  await form.getByLabel('Name').fill(name);
  await form.getByRole('textbox', { name: 'Script', exact: true }).fill('<script>alert(1)');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.getByText('Every <script> needs a matching </script>.')).toBeVisible();
  await form.getByRole('textbox', { name: 'Script', exact: true }).fill(CODE);
  await expect(form.getByRole('switch', { name: 'Admin panel' })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  await qualityGates(admin);
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toBeHidden();
  const row = admin
    .getByRole('list', { name: 'Scripts' })
    .getByRole('listitem')
    .filter({ hasText: name });
  await expect(row).toContainText('Public website · Customer dashboard · Mobile app chat page');
  await expect(row).toContainText('1 inline');
  await expect(admin.getByText('nothing yet')).toHaveCount(0); // the app now opens /chat-widget
  await qualityGates(admin);

  try {
    // Public site: the chatbot runs, nothing is blocked, and our chat button steps aside.
    const visitor = await (await newContext(browser)).newPage();
    await watchPolicy(visitor);
    await visitor.goto('/faqs');
    await expect.poll(() => chatOn(visitor)).toBe('on');
    await expect(visitor.getByRole('link', { name: /Chat with support/ })).toHaveCount(0);
    expect(await blocked(visitor)).toEqual([]);

    // Sign-in page: none.
    await visitor.goto('/login?next=%2Fapp%2Fservices');
    expect(await chatOn(visitor)).toBe('off');
    const customer = await createCustomer({ balance: 100_000 });
    await visitor.getByLabel('Email or phone number').fill(customer.email);
    await visitor.getByRole('textbox', { name: 'Password', exact: true }).fill(customer.password);
    await visitor.getByRole('button', { name: 'Sign in' }).click();

    // Dashboard: a fresh page with the chatbot.
    await expect(visitor).toHaveURL(/\/app\/services$/);
    await expect.poll(() => chatOn(visitor)).toBe('on');

    // Into a purchase (PIN step): a fresh page without it, under a strict policy.
    const fresh = visitor.waitForEvent('load');
    await visitor.getByRole('link', { name: /^Airtime/ }).click();
    await fresh;
    await expect(visitor.getByRole('heading', { name: 'Buy Airtime' })).toBeVisible();
    expect(await chatOn(visitor)).toBe('off');
    const csp = await visitor.evaluate(async () =>
      (await fetch(location.href)).headers.get('content-security-policy'),
    );
    expect(csp).not.toContain('sha256');
    expect(await blocked(visitor)).toEqual([]);

    // The hosted chat page for the mobile app.
    await visitor.goto('/chat-widget');
    await expect.poll(() => chatOn(visitor)).toBe('on');

    // Switched off: gone on the next page load.
    await row.getByRole('switch', { name: `${name} switched on` }).click();
    await expect(row).toContainText('Off');
    await visitor.goto('/faqs');
    await expect(visitor.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await chatOn(visitor)).toBe('off');
    await expect(visitor.getByRole('link', { name: /Chat with support/ })).toBeVisible();
  } finally {
    await db('site_scripts').where({ name }).update({ enabled: false });
  }

  await row.getByRole('button', { name: `Delete ${name}` }).click();
  await admin.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(row).toHaveCount(0);
  const log = await db('audit_logs')
    .where('action', 'like', 'script.%')
    .orderBy('id', 'desc')
    .limit(3)
    .pluck('action');
  expect(log).toEqual(['script.delete', 'script.disable', 'script.create']);
});
