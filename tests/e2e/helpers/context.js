/**
 * A fresh browser context for a second visitor (another user, a signed-out guest) that has
 * already answered the cookie banner, like the default test context (playwright.config.js).
 */
export async function newContext(browser, options = {}) {
  const ctx = await browser.newContext(options);
  const base = new URL(
    process.env.E2E_BASE_URL || `http://127.0.0.1:${process.env.E2E_PORT || 4100}`,
  );
  await ctx.addCookies([
    { name: 'nine_consent', value: 'essential', domain: base.hostname, path: '/' },
  ]);
  return ctx;
}

/** Sign everyone out of a context but keep the cookie choice. */
export const clearSessionCookies = (context) =>
  context.clearCookies({ name: /^(?!nine_consent$)/ });
