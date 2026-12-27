import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createCustomer } from './helpers/db.js';

/**
 * Purchases against the mock VTpass, which follows the sandbox rules: 08011111111,
 * meter 1111111111111 and smartcard 1212121212 succeed; other numbers fail.
 */
async function signIn(page, u, next = '/app/services') {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email or phone number').fill(u.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(u.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(new RegExp(next.replace(/[?]/g, '\\?')));
}

async function payWithPin(page, pin = '2580') {
  await page.getByRole('button', { name: 'Pay now' }).click();
  const dialog = page.getByRole('dialog', { name: 'Enter your PIN' });
  await dialog.getByLabel('Transaction PIN').fill(pin);
  await dialog.getByRole('button', { name: 'Confirm payment' }).click();
}

const noAxeViolations = async (page) => {
  // Colour transitions (e.g. the sidebar's active link) read as low contrast mid-way.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.effect?.getTiming().iterations === Infinity || a.playState !== 'running'),
  );
  await expect(
    // Toasts are checked while static in components.spec; mid-animation they read as low contrast.
    (
      await new AxeBuilder({ page })
        .exclude('[role="status"]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze()
    ).violations.filter((v) => ['serious', 'critical'].includes(v.impact)),
  ).toEqual([]);
};

test.describe('purchases', () => {
  test('the network is picked from the number as it is typed', async ({ page }) => {
    const u = await createCustomer({ balance: 1_000_000 });
    await signIn(page, u);
    await page.goto('/app/buy/airtime');
    const phone = page.getByRole('textbox', { name: /^Phone number/ });
    await phone.fill('080');
    await expect(page.getByTestId('network-detecting')).toBeVisible();
    await phone.fill('0802 123 4567');
    await expect(page.getByText(/selected Airtel for you/)).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Airtel' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    // A hand-picked network (ported number) stays, with a way back.
    await page.getByRole('radio', { name: 'Glo' }).click();
    await expect(page.getByRole('button', { name: 'use Airtel' })).toBeVisible();
    await page.getByRole('button', { name: 'use Airtel' }).click();
    await expect(page.getByRole('radio', { name: 'Airtel' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await phone.fill('0800 123 4567');
    await expect(page.getByText(/couldn’t tell the network/)).toBeVisible();
    await noAxeViolations(page);
  });

  test('buy airtime: pick network and amount, confirm with PIN, see the receipt', async ({
    page,
  }) => {
    const u = await createCustomer({ balance: 1_000_000 });
    await signIn(page, u);
    await expect(page.getByRole('heading', { name: 'Pay bills' })).toBeVisible();
    await noAxeViolations(page);
    await page.getByRole('link', { name: /^Airtime/ }).click();

    await expect(page.getByRole('heading', { name: 'Buy Airtime' })).toBeVisible();
    const phone = page.getByRole('textbox', { name: /^Phone number/ });
    await phone.fill('0801 111 1111');
    await page.getByRole('radio', { name: 'Airtel' }).click();
    await expect(phone).toHaveValue('0801 111 1111'); // switching network keeps the number
    await page.getByRole('radio', { name: '₦500' }).click();
    const summary = page.getByLabel('Review and confirm');
    await expect(summary).toContainText('₦500.00');
    await expect(summary).toContainText('₦10,000.00');
    await noAxeViolations(page);

    // Wrong PIN first
    await page.getByRole('button', { name: 'Pay now' }).click();
    const dialog = page.getByRole('dialog', { name: 'Enter your PIN' });
    await dialog.getByLabel('Transaction PIN').fill('1111');
    await dialog.getByRole('button', { name: 'Confirm payment' }).click();
    await expect(dialog.getByText('Incorrect PIN.')).toBeVisible();
    await dialog.getByLabel('Transaction PIN').fill('2580');
    await dialog.getByRole('button', { name: 'Confirm payment' }).click();

    await expect(page.getByRole('heading', { name: 'Payment successful' })).toBeVisible();
    await expect(page.getByText('₦500.00').first()).toBeVisible();
    await expect(page.getByText('Airtel', { exact: true })).toBeVisible();
    await noAxeViolations(page);

    await page.getByRole('link', { name: 'All transactions' }).click();
    await expect(page.getByRole('heading', { name: 'Transactions' })).toBeVisible();
    await expect(page.getByText('08011111111').locator('visible=true').first()).toBeVisible();
  });

  test('buy electricity: verify the meter, pay, and the token is shown', async ({ page }) => {
    const u = await createCustomer({ balance: 1_000_000 });
    await signIn(page, u, '/app/buy/electricity-bill');
    await page.getByLabel('Electricity company').selectOption('ikeja-electric');
    await page.getByLabel('Meter type').selectOption('prepaid');
    await page.getByRole('textbox', { name: /^Meter number/ }).fill('1111111111111');
    await page.getByRole('button', { name: 'Verify meter' }).click();
    await expect(page.getByText('TEST METER CUSTOMER').first()).toBeVisible();
    await page.getByRole('radio', { name: '₦2,000' }).click();
    await payWithPin(page);

    await expect(page.getByRole('heading', { name: 'Payment successful' })).toBeVisible();
    await expect(page.getByTestId('token')).toHaveText(/^\d{4}(-\d{4}){4}$/);
    await expect(page.getByText('TEST METER CUSTOMER')).toBeVisible();
    const [pdf] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download receipt' }).click(),
    ]);
    expect(pdf.suggestedFilename()).toMatch(/^receipt-.*\.pdf$/);
  });

  test('buy a data plan and renew a TV bouquet', async ({ page }) => {
    const u = await createCustomer({ balance: 1_000_000 });
    await signIn(page, u, '/app/buy/data');
    await page.getByRole('textbox', { name: /^Phone number/ }).fill('08011111111');
    await page.getByLabel('Data plan').selectOption({ label: 'N1000 1.5GB - 30 days — ₦1,000.00' });
    await expect(page.getByLabel('Review and confirm')).toContainText('₦1,000.00');
    await payWithPin(page);
    await expect(page.getByRole('heading', { name: 'Payment successful' })).toBeVisible();
    await expect(page.getByText('N1000 1.5GB - 30 days').first()).toBeVisible();

    await page.goto('/app/buy/tv-subscription');
    await page.getByRole('radio', { name: 'DStv' }).click();
    await page.getByRole('textbox', { name: /^Smartcard/ }).fill('1212121212');
    await page.getByLabel('What do you want to do?').selectOption('renew');
    await page.getByRole('button', { name: 'Verify card' }).click();
    await expect(page.getByText('TEST DECODER').first()).toBeVisible();
    await expect(page.getByLabel('Review and confirm')).toContainText('₦1,850.00');
    await payWithPin(page);
    await expect(page.getByRole('heading', { name: 'Payment successful' })).toBeVisible();
    await expect(page.getByText('₦1,850.00').first()).toBeVisible();
  });

  test('buy WAEC result checker PINs; NECO is coming soon with a waitlist', async ({
    page,
  }, info) => {
    const u = await createCustomer({ balance: 1_000_000 });
    await signIn(page, u, '/app/services');
    await expect(page.getByText(/cable TV and exam PINs/)).toBeVisible();
    await page.getByRole('link', { name: /Exam PINs/ }).click();
    await expect(page).toHaveURL(/\/app\/buy\/education$/);
    await page.getByLabel('Quantity').fill('2');
    await page.getByRole('textbox', { name: /^Phone number/ }).fill('08011111111');
    await expect(page.getByLabel('Review and confirm')).toContainText('₦1,800.00');
    await noAxeViolations(page);
    await payWithPin(page);
    await expect(page.getByRole('heading', { name: 'Payment successful' })).toBeVisible();
    const pins = page.getByRole('region', { name: 'Your PINs' });
    await expect(pins.getByText('098765432110')).toBeVisible();
    await expect(pins.getByText('098765432111')).toBeVisible();
    if (process.env.SHOTS_DIR)
      await page.screenshot({
        path: `${process.env.SHOTS_DIR}/waec-receipt-${info.project.name}.png`,
        fullPage: true,
      });

    await page.goto('/app/services');
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page
      .getByRole('list', { name: 'Coming soon' })
      .getByRole('link', { name: /NECO PIN/ })
      .click();
    await expect(page.getByRole('heading', { name: 'NECO PINs', level: 1 })).toBeVisible();
    await page.getByRole('button', { name: /Notify me/ }).click();
    await expect(page.getByText(/when NECO PINs are available/)).toBeVisible();
    await noAxeViolations(page);
  });

  test('a failed purchase is refunded automatically', async ({ page }) => {
    const u = await createCustomer({ balance: 100_000 });
    await signIn(page, u, '/app/buy/airtime');
    await page.getByRole('textbox', { name: /^Phone number/ }).fill('08099999999');
    await page.getByRole('radio', { name: '₦200' }).click();
    await payWithPin(page);
    await expect(page.getByRole('heading', { name: 'Payment failed' })).toBeVisible();
    await expect(page.getByText('Refunded to your wallet.')).toBeVisible();
    await page.goto('/app/wallet');
    await expect(page.getByTestId('wallet-balance')).toHaveText('₦1,000.00');
  });

  test('not enough money: the summary says so and offers funding', async ({ page }) => {
    const u = await createCustomer({ balance: 10_000 });
    await signIn(page, u, '/app/buy/airtime');
    await page.getByRole('textbox', { name: /^Phone number/ }).fill('08011111111');
    await page.getByRole('radio', { name: '₦500' }).click();
    await expect(page.getByText('Insufficient balance')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Fund wallet' })).toBeVisible();
  });
});
