import { test, expect } from '@playwright/test';

test('API health is ok', async ({ request }) => {
  const res = await request.get('/api/v1/health');
  expect(res.ok()).toBeTruthy();
  const body = await res.json();
  expect(body.checks.database.status).toBe('up');
  expect(['ok', 'degraded']).toContain(body.status); // degraded = jobs idle on this test server
});

test('unknown client routes fall back to the SPA 404 page', async ({ page }) => {
  await page.goto('/does-not-exist');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});
