import { describe, it, expect, afterAll, beforeAll, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { saveIntegration } from '../../src/integrations/store.js';
import { getSetting } from '../../src/services/settings.js';
import { browser, newUser } from './helpers/client.js';

/**
 * Captcha (Cloudflare Turnstile) once an admin enables it: always on signup, and on sign-in
 * after `auth.captchaAfterFailures` failed attempts. Turnstile itself is stubbed; tokens
 * "good-token" pass, anything else fails.
 */
const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const A = '/api/v1';
const realFetch = globalThis.fetch;
let before;

beforeAll(async () => {
  before = await db('integrations').where({ provider: 'captcha' }).first();
  await saveIntegration(
    db,
    'captcha',
    {
      enabled: true,
      mode: 'live',
      secrets: { secretKey: 'turnstile-secret' },
      public: { provider: 'turnstile', siteKey: 'site-key-1' },
    },
    null,
  );
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    if (String(url).includes('challenges.cloudflare.com')) {
      const token = new URLSearchParams(String(init.body)).get('response');
      return new Response(JSON.stringify({ success: token === 'good-token' }));
    }
    return realFetch(url, init);
  });
});

afterAll(async () => {
  vi.restoreAllMocks();
  await db('integrations').where({ provider: 'captcha' }).del();
  if (before) await db('integrations').insert(before);
  await db.destroy();
});

describe('captcha', () => {
  it('publishes the site key, never the secret', async () => {
    const res = await browser(app).get(`${A}/auth/config`);
    expect(res.body.captchaSiteKey).toBe('site-key-1');
    expect(JSON.stringify(res.body)).not.toContain('turnstile-secret');
  });

  it('is required on signup', async () => {
    const c = browser(app);
    const u = newUser();
    let res = await c.post(`${A}/auth/signup`, u);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('CAPTCHA_REQUIRED');
    res = await c.post(`${A}/auth/signup`, { ...u, captchaToken: 'forged' });
    expect(res.body.error.code).toBe('CAPTCHA_REQUIRED');
    res = await c.post(`${A}/auth/signup`, { ...u, captchaToken: 'good-token' });
    expect(res.status).toBe(201);
  });

  it('is required on sign-in after repeated failures', async () => {
    const threshold = await getSetting(db, 'auth.captchaAfterFailures');
    // Failures count per account OR per IP; earlier suites failed sign-ins from this same IP.
    await db('login_history').where('success', false).del();
    const c = browser(app);
    const u = newUser();
    expect((await c.post(`${A}/auth/signup`, { ...u, captchaToken: 'good-token' })).status).toBe(
      201,
    );
    const attempt = (body) =>
      browser(app).post(`${A}/auth/login`, {
        identifier: u.email,
        password: 'Wrong-pass-123',
        ...body,
      });
    for (let i = 0; i < threshold; i++) expect((await attempt()).status).toBe(401);
    let res = await attempt();
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('CAPTCHA_REQUIRED');
    // Even the right password needs the check now; with it, sign-in works.
    res = await attempt({ password: u.password });
    expect(res.body.error.code).toBe('CAPTCHA_REQUIRED');
    res = await attempt({ password: u.password, captchaToken: 'good-token' });
    expect(res.status).toBe(200);
  });
});
