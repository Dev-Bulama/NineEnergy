import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const PAGES = [
  '/',
  '/services',
  '/services/electricity',
  '/about',
  '/faqs',
  '/careers',
  '/contact',
  '/terms',
  '/privacy',
  '/refund-policy',
];
const isDesktop = (page) => (page.viewportSize()?.width ?? 0) >= 1024;

test.describe('landing page', () => {
  test('renders every CMS section', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('The Nine Energy');
    const services = page.getByRole('region', { name: 'Services' });
    // Live services show; gas and oil (coming soon) are reached from "And More Utilities",
    // the only "more" card.
    await expect(services.getByRole('link')).toHaveCount(4);
    await expect(services.getByRole('button')).toHaveCount(0);
    await expect(page.getByText('Trusted by Millions')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Simple. Fast. Reliable.' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Why Choose/ })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Get Started Now' }).first()).toBeVisible();
    await services.getByRole('link', { name: /And More Utilities/ }).click();
    await expect(page).toHaveURL(/\/services$/);
  });

  test('service card navigates to its page and updates the title', async ({ page }) => {
    await page.goto('/');
    await page
      .getByRole('region', { name: 'Services' })
      .getByRole('link', { name: /Electricity Token/ })
      .click();
    await expect(page).toHaveURL(/\/services\/electricity$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('electricity tokens');
    await expect(page).toHaveTitle('Electricity Tokens | The Nine Energy');
  });
});

test.describe('navigation', () => {
  test('desktop: services dropdown opens, closes with Escape and navigates', async ({ page }) => {
    test.skip(!isDesktop(page), 'desktop-only navigation');
    await page.goto('/');
    const trigger = page.getByRole('button', { name: 'Services' });
    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await trigger.click();
    const menu = page.locator('#services-menu');
    await expect(menu.getByRole('link', { name: 'Cooking Gas (LPG)' })).toHaveCount(0);
    await menu.getByRole('button', { name: 'More (coming soon)' }).click();
    await menu.getByRole('link', { name: 'Cooking Gas (LPG)' }).click();
    await expect(page).toHaveURL(/\/services\/gas$/);
  });

  test('mobile/tablet: hamburger opens the drawer and navigates', async ({ page }) => {
    test.skip(isDesktop(page), 'drawer is for smaller screens');
    await page.goto('/');
    await page.getByRole('button', { name: 'Open menu' }).click();
    const drawer = page.getByRole('dialog', { name: 'Menu' });
    await expect(drawer).toBeVisible();
    await drawer.getByRole('link', { name: 'FAQs' }).click();
    await expect(page).toHaveURL(/\/faqs$/);
    await expect(drawer).toBeHidden();
  });

  test('skip link and footer legal links work', async ({ page }) => {
    await page.goto('/');
    // Wait for the app to render before tabbing, or the first Tab lands on the bare document.
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
    await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy Policy' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeVisible();
    // The full policy, not the old DRAFT placeholder.
    await expect(page.getByRole('note')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Your rights' })).toBeVisible();
    await expect(page.getByText(/Nigeria Data Protection Act 2023/).first()).toBeVisible();
  });
});

test.describe('FAQs', () => {
  test('search, category filter and accordion', async ({ page }) => {
    await page.goto('/faqs');
    await expect(page.locator('details')).not.toHaveCount(0);
    await page.getByLabel('Search FAQs', { exact: true }).fill('refunded');
    await expect(page.locator('details')).toHaveCount(1);
    await page.locator('summary').first().click();
    await expect(page.getByText(/refunded to your wallet automatically/i)).toBeVisible();
    await page.getByLabel('Search FAQs', { exact: true }).fill('zzzz-nothing');
    await expect(page.getByText('No matching questions')).toBeVisible();
    await page.getByRole('button', { name: 'Clear Search FAQs' }).click();
    await page.getByRole('button', { name: 'Wallet', exact: true }).click();
    await expect(page.locator('details')).toHaveCount(1);
  });
});

test.describe('contact form', () => {
  test('shows validation errors, then sends', async ({ page }) => {
    await page.goto('/contact');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByText('Please enter your name')).toBeVisible();
    await expect(page.getByText('Enter a valid email address')).toBeVisible();

    await page.getByLabel('Full name').fill('Chidi Okafor');
    await page.getByLabel('Email').fill(`chidi+${Date.now()}@example.com`);
    await page.getByLabel('Subject').fill('Gas delivery question');
    await page.getByLabel('Message').fill('Do you deliver 12.5kg cylinders to Lekki?');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByRole('heading', { name: 'Message sent' })).toBeVisible();
  });
});

test.describe('SEO', () => {
  test('server-rendered meta per route', async ({ request }) => {
    const about = await (await request.get('/about')).text();
    expect(about).toContain('<title>About Us | The Nine Energy</title>');
    expect(about).toContain('name="description"');
    expect(about).toContain('property="og:image"');
    const home = await (await request.get('/')).text();
    expect(home).toContain('"@type":"Organization"');
    const sitemap = await (await request.get('/sitemap.xml')).text();
    expect(sitemap).toContain('/services/electricity</loc>');
  });
});

test.describe('quality gates on every public page', () => {
  for (const path of PAGES) {
    test(`${path}: no horizontal overflow and no serious a11y violations`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator('main h1').first()).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze();
      const serious = results.violations.filter((v) => ['serious', 'critical'].includes(v.impact));
      expect(
        serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
      ).toEqual([]);
    });
  }
});
