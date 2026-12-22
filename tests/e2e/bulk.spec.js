import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { createCustomer, db } from './helpers/db.js';
import { qualityGates } from './helpers/admin.js';

/** Stage 11: an agent uploads a CSV, checks the preview, confirms with the PIN, gets results. */
test('agents buy airtime for many numbers from a CSV', async ({ page }, info) => {
  test.setTimeout(90_000);
  const c = await createCustomer({ balance: 500_000 });
  await db('users').where({ id: c.id }).update({ tier: 'agent' });
  const file = path.join(os.tmpdir(), `bulk-${info.project.name}-${Date.now()}.csv`);
  fs.writeFileSync(
    file,
    ['phone,network,amount', '08011111111,MTN,500', '08011111111,Airtel,200', '0801,MTN,100'].join(
      '\n',
    ),
  );

  await page.goto('/login?next=%2Fapp%2Fbulk');
  await page.getByLabel('Email or phone number').fill(c.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(c.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Bulk purchase', level: 1 })).toBeVisible();
  await qualityGates(page);

  await page.locator('#bulk-file').setInputFiles(file);
  await expect(page.getByText(path.basename(file))).toBeVisible();
  await page.getByRole('button', { name: 'Check rows' }).click();

  await expect(page.getByRole('heading', { name: 'Bulk airtime' })).toBeVisible();
  await expect(page.getByText('1 row can’t be bought')).toBeVisible();
  await expect(
    page.getByText('Enter a valid Nigerian phone number').locator('visible=true'),
  ).toBeVisible();
  await qualityGates(page);
  await page.getByRole('button', { name: /^Buy 2 for ₦/ }).click();
  await page.getByLabel('Transaction PIN').fill('2580');
  await page.getByRole('button', { name: 'Confirm and buy' }).click();

  await expect(page.getByText('Finished', { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  await expect(page.getByText('2 delivered')).toBeVisible();
  await qualityGates(page);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download results' }).click();
  expect((await download).suggestedFilename()).toMatch(/^bulk-airtime-.*\.csv$/);

  await page.getByRole('link', { name: 'Bulk purchase' }).first().click();
  await expect(page.getByText('Airtime · 2 numbers')).toBeVisible();
  fs.rmSync(file, { force: true });
});

test('customers are pointed to the upgrade', async ({ page }) => {
  const c = await createCustomer();
  await page.goto('/login?next=%2Fapp%2Fbulk');
  await page.getByLabel('Email or phone number').fill(c.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(c.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('For agents and resellers')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ask to upgrade' })).toBeVisible();
});
