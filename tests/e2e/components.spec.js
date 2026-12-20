import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('/dev/components (design system)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/dev/components');
    await expect(page.getByRole('heading', { name: 'Component Library' })).toBeVisible();
  });

  test('has no serious or critical accessibility violations', async ({ page }) => {
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    const serious = results.violations.filter((v) => ['serious', 'critical'].includes(v.impact));
    expect(
      serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
    ).toEqual([]);
  });

  test('no horizontal overflow', async ({ page }) => {
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('amount chips and network tiles update the review panel', async ({ page }) => {
    await page.getByRole('radio', { name: 'Airtel' }).click();
    await expect(page.getByRole('radio', { name: 'Airtel' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await page.getByRole('radio', { name: '₦500', exact: true }).click();
    const summary = page.locator('dl').filter({ hasText: 'Total Amount' });
    await expect(summary).toContainText('₦500.00');
    // The review panel's provider block shows the selected network name.
    const review = page.locator('section[aria-labelledby="airtime"]');
    await expect(review.getByText('Airtel', { exact: true })).toHaveCount(2);
  });

  test('phone validation shows an error', async ({ page }) => {
    const phone = page.getByLabel('Phone Number', { exact: true });
    await phone.fill('0812');
    await expect(page.getByRole('alert')).toContainText('valid 11-digit');
    await page.getByRole('button', { name: 'Clear Phone Number' }).click();
    await expect(phone).toHaveValue('');
  });

  test('stepper advances', async ({ page }) => {
    await page.getByRole('button', { name: 'Next step' }).click();
    await expect(page.locator('[aria-current="step"]')).toContainText('Confirm Payment');
  });

  test('modal: opens, traps focus, closes with Escape and restores focus', async ({ page }) => {
    const opener = page.getByRole('button', { name: 'Open modal' });
    await opener.click();
    const dialog = page.getByRole('dialog', { name: 'Top Up More, Save More!' });
    await expect(dialog).toBeVisible();
    for (let i = 0; i < 5; i += 1) await page.keyboard.press('Tab');
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  });

  test('drawer opens and closes', async ({ page }) => {
    await page.getByRole('button', { name: 'Open drawer' }).click();
    await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible();
    await page.getByRole('button', { name: 'Close menu' }).click();
    await expect(page.getByRole('dialog', { name: 'Menu' })).toBeHidden();
  });

  test('toasts appear and can be dismissed', async ({ page }) => {
    await page.getByRole('button', { name: 'Error toast' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'refunded' })).toBeVisible();
    await page.getByRole('button', { name: 'Dismiss notification' }).click();
    await expect(page.getByText('You have been refunded.')).toBeHidden();
  });

  test('table switches to skeleton while loading', async ({ page }) => {
    await page.getByRole('button', { name: 'Toggle loading' }).click();
    await expect(page.locator('[aria-busy="true"]').first()).toBeVisible();
  });
});
