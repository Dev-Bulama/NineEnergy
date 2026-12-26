import { test, expect } from '@playwright/test';
import { createCustomer, createStaff } from './helpers/db.js';
import { adminSignIn } from './helpers/admin.js';

/** A ticket from a customer lights up the bell and the Support item in the admin sidebar. */
test('new tickets show on the bell and as a count next to Support', async ({
  page,
  request,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'The sidebar is a drawer on small screens');
  const support = await createStaff(['support']);
  await adminSignIn(page, support, '/admin');
  const nav = page.getByRole('navigation', { name: 'Admin' });
  const supportLink = nav.getByRole('link', { name: /^Support/ });
  await expect(supportLink).toBeVisible();
  const countNow = async () => {
    const badge = supportLink.locator('[aria-label$="waiting"]');
    if (!(await badge.count())) return 0;
    return Number((await badge.getAttribute('aria-label')).split(' ')[0]);
  };
  const before = await countNow();

  // A customer opens a ticket (through the API, as the app does).
  const u = await createCustomer({ balance: 0 });
  const login = await request.post('/api/v1/auth/login', {
    data: { identifier: u.email, password: u.password },
  });
  expect(login.ok()).toBeTruthy();
  // Cookie sessions send the CSRF cookie back as a header (as the website does).
  const csrf = (await request.storageState()).cookies.find((c) => c.name === 'nine_csrf')?.value;
  const t = await request.post('/api/v1/support/tickets', {
    headers: { 'X-CSRF-Token': csrf },
    data: {
      subject: 'Token not received',
      category: 'other',
      message: 'My meter token did not come.',
    },
  });
  expect(t.status()).toBe(201);
  const ref = (await t.json()).ticket.reference;

  // The live notification arrives and the counts refresh without reloading.
  await expect(supportLink).toContainText(String(before + 1), { timeout: 15_000 });
  await expect(page.getByRole('link', { name: /^Notifications, \d+ unread$/ })).toBeVisible();
  await page.getByRole('link', { name: /^Notifications, \d+ unread$/ }).click();
  await page
    .getByRole('button', { name: new RegExp(`New ticket ${ref}`) })
    .first()
    .click();
  await expect(page).toHaveURL(new RegExp(`/admin/support/${ref}`));
});
