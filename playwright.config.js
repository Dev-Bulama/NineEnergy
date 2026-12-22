import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT || 4100);
const BASE_URL = process.env.E2E_BASE_URL || `http://127.0.0.1:${PORT}`;

/**
 * E2E runs against the API serving the built SPA (same as production on hPanel),
 * using the TEST database. Three viewport projects cover desktop/tablet/mobile.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'off',
    screenshot: 'only-on-failure',
    // Visitors have already answered the cookie banner (tests/e2e/extras.spec.js covers it),
    // and the service worker stays out of the way except in the PWA test.
    storageState: {
      cookies: [
        {
          name: 'nine_consent',
          value: 'essential',
          domain: new URL(BASE_URL).hostname,
          path: '/',
          expires: -1,
          httpOnly: false,
          secure: false,
          sameSite: 'Lax',
        },
      ],
      origins: [],
    },
    serviceWorkers: 'block',
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
    { name: 'tablet', use: { viewport: { width: 768, height: 1024 } } },
    { name: 'mobile', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' } },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: 'VITE_SHOW_DEV_PAGES=true npm run build && node scripts/e2e-server.mjs',
        url: `${BASE_URL}/api/v1/health`,
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
        env: { NODE_ENV: 'test', PORT: String(PORT) },
      },
});
