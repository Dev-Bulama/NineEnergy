import { newContext } from './helpers/context.js';
import http from 'node:http';
import crypto from 'node:crypto';
import { test, expect } from '@playwright/test';
import { createCustomer, createStaff, db } from './helpers/db.js';
import { adminSignIn, qualityGates } from './helpers/admin.js';

/**
 * Stage 11 reseller journey: ask to upgrade → staff approve → create an API key and a webhook
 * → buy through the API → signed webhook arrives → staff revoke the key.
 */

let receiver;
let hookUrl;
const received = [];
test.beforeAll(async () => {
  receiver = http
    .createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        received.push({ signature: req.headers['x-nine-signature'], body });
        res.writeHead(200).end('ok');
      });
    })
    .listen(0, '127.0.0.1');
  await new Promise((r) => receiver.once('listening', r));
  hookUrl = `http://127.0.0.1:${receiver.address().port}/hooks/nine`;
});
test.afterAll(() => receiver?.close());

test('a reseller connects with the API and hears back by webhook', async ({ browser }, info) => {
  test.setTimeout(120_000);
  const business = `Hub ${info.project.name} ${Date.now().toString(36)}`;
  const c = await createCustomer({ balance: 2_000_000 });
  const page = await (await newContext(browser)).newPage();
  await page.goto('/login?next=%2Fapp%2Fsettings%2Fdevelopers');
  await page.getByLabel('Email or phone number').fill(c.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(c.password);
  await page.getByRole('button', { name: 'Sign in' }).click();

  // 1. Ask to become a reseller.
  await expect(page.getByRole('heading', { name: 'Become an agent or reseller' })).toBeVisible();
  await qualityGates(page);
  await page.getByLabel('I want to be').selectOption('reseller');
  await page.getByLabel('Business name').fill(business);
  await page.getByLabel('Expected monthly sales (optional)').selectOption('2m_10m');
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByText('Waiting for review')).toBeVisible();

  // 2. Staff approve it.
  const staff = await createStaff(['admin']);
  const admin = await (await newContext(browser)).newPage();
  await adminSignIn(admin, staff, '/admin/users/upgrades');
  const row = admin
    .getByRole('row', { name: new RegExp(business) })
    .or(admin.getByRole('listitem').filter({ hasText: business }));
  await expect(row.first()).toBeVisible();
  await qualityGates(admin);
  await row.first().getByRole('button', { name: 'Approve' }).click();
  await admin.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
  await expect(admin.getByText('Approved. The customer has been told.')).toBeVisible();

  // 3. The reseller creates a key (shown once) and a webhook.
  await page.reload();
  await expect(page.getByText('Reseller pricing')).toBeVisible();
  await page.getByRole('button', { name: 'Create key' }).click();
  const create = page.getByRole('dialog', { name: 'Create an API key' });
  await create.getByLabel('Name').fill('Shop server');
  await create.getByRole('button', { name: 'Create key' }).click();
  const shown = page.getByRole('dialog', { name: 'Your new API key' });
  const key = (await shown.locator('code').innerText()).trim();
  expect(key).toMatch(/^nk_[a-z0-9]{12}_/);
  await qualityGates(page);
  await shown.getByRole('button', { name: 'I’ve saved it' }).click();
  await expect(page.getByText(key)).toHaveCount(0);
  await expect(page.getByText('Shop server')).toBeVisible();

  await page.getByLabel('Endpoint URL').fill(hookUrl);
  await page.getByRole('button', { name: 'Add webhook' }).click();
  const secretDialog = page.getByRole('dialog', { name: 'Your signing secret' });
  const secret = (await secretDialog.locator('code').innerText()).trim();
  expect(secret).toMatch(/^whsec_/);
  await secretDialog.getByRole('button', { name: 'I’ve saved it' }).click();
  await page.getByRole('button', { name: 'Send test' }).click();
  await expect(page.getByText(/Test delivered \(HTTP 200\)/)).toBeVisible();

  // 4. Buy through the API.
  const ref = `e2e-${crypto.randomBytes(5).toString('hex')}`;
  const res = await page.request.post('/api/v1/reseller/purchases', {
    headers: { 'X-API-Key': key },
    data: { reference: ref, service: 'mtn', beneficiary: '08011111111', amount: 50_000 },
  });
  expect(res.status()).toBe(201);
  const out = await res.json();
  expect(out.transaction).toMatchObject({ clientReference: ref, status: 'successful' });

  await expect
    .poll(() => received.find((r) => r.body.includes(ref)), { timeout: 10_000 })
    .toBeTruthy();
  const hook = received.find((r) => r.body.includes(ref));
  const [, t, v1] = /^t=(\d+),v1=([a-f0-9]{64})$/.exec(hook.signature);
  expect(crypto.createHmac('sha256', secret).update(`${t}.${hook.body}`).digest('hex')).toBe(v1);
  expect(JSON.parse(hook.body).event).toBe('transaction.successful');

  await page.reload();
  await expect(page.getByText(out.transaction.reference)).toBeVisible();
  await qualityGates(page);

  // 5. Staff see the key on the customer's API tab and revoke it.
  const { public_id: publicId } = await db('users').where({ id: c.id }).first('public_id');
  await admin.goto(`/admin/users/${publicId}`);
  await admin.getByRole('tab', { name: 'API' }).click();
  await expect(admin.getByText('Shop server').locator('visible=true').first()).toBeVisible();
  await qualityGates(admin);
  await admin.getByRole('button', { name: 'Revoke' }).locator('visible=true').first().click();
  const dialog = admin.getByRole('dialog');
  await dialog.getByRole('textbox').fill('Customer reported the key leaked');
  await dialog.getByRole('button', { name: 'Revoke key' }).click();
  await expect(admin.getByText('Key revoked.')).toBeVisible();
  const after = await page.request.get('/api/v1/reseller/balance', {
    headers: { 'X-API-Key': key },
  });
  expect(after.status()).toBe(401);
});

test('the API reference is public', async ({ page }) => {
  await page.goto('/developers');
  await expect(page.getByRole('heading', { name: 'Reseller API', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Checking signatures' })).toBeVisible();
  await qualityGates(page);
});
