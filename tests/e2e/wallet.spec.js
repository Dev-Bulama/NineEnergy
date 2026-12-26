import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createVerifiedUser } from './helpers/db.js';

async function signIn(page, u) {
  await page.goto('/login?next=/app/wallet');
  await page.getByLabel('Email or phone number').fill(u.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(u.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Wallet', exact: true })).toBeVisible();
}

test.describe('wallet', () => {
  test('fund by card through Paystack checkout, see the credit, hide the balance', async ({
    page,
  }) => {
    const u = await createVerifiedUser();
    await signIn(page, u);
    await expect(page.getByTestId('wallet-balance')).toHaveText('₦0.00');
    await expect(page.getByText('No activity yet')).toBeVisible();

    await page.getByRole('button', { name: 'Fund wallet' }).click();
    const dialog = page.getByRole('dialog', { name: 'Fund wallet' });
    await dialog.getByRole('radio', { name: '₦2,000' }).click();
    const breakdown = dialog.getByLabel('Payment breakdown');
    await expect(breakdown).toContainText('₦2,000.00');
    await expect(breakdown).toContainText('₦30.46'); // 1.5% grossed up
    await expect(
      (await new AxeBuilder({ page }).include('[role="dialog"]').analyze()).violations,
    ).toEqual([]);

    // Other amount validation
    await dialog.getByRole('radio', { name: 'Other' }).click();
    await dialog.getByLabel('Amount (₦)').fill('50');
    await expect(dialog.getByText(/Enter between ₦100.00 and ₦500,000.00/)).toBeVisible();
    await dialog.getByLabel('Amount (₦)').fill('2500');
    await expect(breakdown).toContainText('₦2,639.60'); // ₦100 flat fee applies from ₦2,500;

    await dialog.getByRole('button', { name: /^Pay ₦/ }).click();
    await expect(page).toHaveTitle('Mock Paystack checkout');
    await page.getByRole('button', { name: /^Pay NGN/ }).click();

    await expect(
      page.getByRole('heading', { name: '₦2,500.00 added to your wallet' }),
    ).toBeVisible();
    await expect(page.getByText('New balance: ₦2,500.00')).toBeVisible();
    await page.getByRole('link', { name: 'Back to wallet' }).click();
    await expect(page.getByTestId('wallet-balance')).toHaveText('₦2,500.00');
    await expect(
      page
        .getByText(/^\+₦2,500\.00$/)
        .locator('visible=true')
        .first(),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Hide balance' }).click();
    await expect(page.getByTestId('wallet-balance')).toHaveText('₦ ••••••');
    await page.reload();
    await expect(page.getByTestId('wallet-balance')).toHaveText('₦ ••••••');
    await page.getByRole('button', { name: 'Show balance' }).click();
    await expect(page.getByTestId('wallet-balance')).toHaveText('₦2,500.00');

    // Statement downloads
    const [csv] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'CSV' }).click(),
    ]);
    expect(csv.suggestedFilename()).toMatch(/^nine-energy-statement-.*\.csv$/);
    const [pdf] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'PDF' }).click(),
    ]);
    expect(pdf.suggestedFilename()).toMatch(/\.pdf$/);

    await expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });

  test('cancelled checkout shows not completed, and no money moves', async ({ page }) => {
    const u = await createVerifiedUser();
    await signIn(page, u);
    await page.getByRole('button', { name: 'Fund wallet' }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /^Pay ₦/ })
      .click();
    await page.getByRole('button', { name: 'Cancel payment' }).click();
    await expect(page.getByRole('heading', { name: 'Payment not completed' })).toBeVisible();
    await page.getByRole('link', { name: 'Back to wallet' }).click();
    await expect(page.getByTestId('wallet-balance')).toHaveText('₦0.00');
  });

  test('get a dedicated account number for bank transfers', async ({ page }) => {
    const u = await createVerifiedUser();
    await signIn(page, u);
    await page.getByRole('button', { name: 'Get my account number' }).click();
    await expect(page.getByText('Test Bank')).toBeVisible(); // test keys use Paystack's test bank
    await expect(page.getByLabel(/^Account number/)).toHaveText(/^\d{10}$/);
  });
});
