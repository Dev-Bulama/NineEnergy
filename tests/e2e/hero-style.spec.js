import { test, expect } from '@playwright/test';
import { setHeroStyle } from './helpers/db.js';

// Changes shared CMS state, so it runs once (desktop) and restores style A afterwards.
test.describe.configure({ mode: 'serial' });

test.afterAll(async () => {
  await setHeroStyle('A'); // the shared pool stays open for other specs in this worker
});

test('admin-switchable hero: style B shows the house art and red nav pill', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'shared CMS state: desktop only');
  await setHeroStyle('B');
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Powering Your World');
  await expect(page.locator('img[src*="hero-b"]')).toHaveCount(1);
  const pill = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' });
  await expect(pill).toHaveClass(/bg-flame-deep/);

  await setHeroStyle('A');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Powering Your Life');
  await expect(pill).toHaveClass(/bg-primary/);
});
