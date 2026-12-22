import { test, expect } from '@playwright/test';
import crypto from 'node:crypto';
import { createCustomer, createStaff, db } from './helpers/db.js';
import { adminSignIn, qualityGates } from './helpers/admin.js';

test.describe.configure({ mode: 'serial' });

test('super admin connects the chat provider; orders appear matched to customers', async ({
  page,
  request,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'One full run; layout is covered below.');
  const sa = await createStaff(['super_admin']);
  const u = await createCustomer();
  const phone = (await db('users').where({ id: u.id }).first('phone')).phone;
  await adminSignIn(page, sa, '/admin/chat-orders');
  await expect(page.getByRole('heading', { name: 'Connect your chat provider' })).toBeVisible();
  const create = page.getByRole('button', { name: /^(Create|Replace) key$/ });
  await create.click();
  if (await page.getByRole('dialog', { name: 'Replace the key?' }).isVisible())
    await page.getByRole('dialog').getByRole('button', { name: 'Replace key' }).click();
  const key = await page.getByTestId('chat-orders-key').innerText();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText(`Key ending ${key.slice(-4)}`)).toBeVisible();

  const reference = `ZT-${crypto.randomBytes(4).toString('hex')}`;
  const res = await request.post('/api/v1/integrations/chat-orders', {
    headers: { 'X-Api-Key': key },
    data: {
      reference,
      amount: 2500,
      service: 'data',
      product: 'Airtel 5GB',
      customer: { phone: phone.replace('+234', '0') },
    },
  });
  expect(res.status()).toBe(201);
  await page.getByLabel('Search', { exact: true }).fill(reference);
  const row = page.getByRole('row').filter({ hasText: reference });
  await expect(row).toContainText('Airtel 5GB');
  await expect(row).toContainText(`${u.firstName} ${u.lastName}`);
  await expect(row).toContainText('₦2,500');
});

test('chat orders page fits every screen', async ({ page }) => {
  const staff = await createStaff(['finance']);
  await adminSignIn(page, staff, '/admin/chat-orders');
  await expect(page.getByRole('heading', { name: 'Chat orders', level: 1 })).toBeVisible();
  // Finance can read orders but not manage the key.
  await expect(page.getByRole('heading', { name: 'Connect your chat provider' })).toHaveCount(0);
  await qualityGates(page);
});
