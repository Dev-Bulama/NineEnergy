import { test, expect } from '@playwright/test';

test('API health is ok', async ({ request }) => {
  const res = await request.get('/api/v1/health');
  expect(res.ok()).toBeTruthy();
  expect((await res.json()).status).toBe('ok');
});

test('placeholder landing renders with brand and live API status', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/The Nine Energy/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Powering Your Life');
  await expect(page.getByLabel('The Nine Energy').first()).toBeVisible();
  await expect(page.getByTestId('api-status')).toHaveText('API: ok');
});

test('unknown client routes fall back to the SPA 404 page', async ({ page }) => {
  await page.goto('/does-not-exist');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});

test('no horizontal overflow at this viewport', async ({ page }) => {
  await page.goto('/');
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
