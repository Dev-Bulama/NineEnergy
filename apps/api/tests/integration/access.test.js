import request from 'supertest';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { fixtures, A } from './helpers/fixtures.js';

/**
 * Route-wide access checks (Stage 12 security review). Every route the app registers is found
 * by walking the router, so a new route can't slip through without being classified here.
 */
const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { customer } = fixtures(db, app);

function routes() {
  const out = [];
  const walk = (stack, depth) => {
    for (const l of stack) {
      if (l.route) {
        const base = depth >= 2 ? A : '';
        for (const m of Object.keys(l.route.methods))
          out.push({ method: m, path: base + l.route.path });
      } else if (l.handle?.stack) walk(l.handle.stack, depth + 1);
    }
  };
  walk(app.router.stack, 0);
  return out;
}
const concrete = (p) =>
  p.replace(/\{\*\w+\}/g, 'x').replace(/:(\w+)/g, (_m, n) => (/id$/i.test(n) ? '1' : 'x'));
const call = (agent, { method, path }) =>
  agent[method === 'delete' ? 'delete' : method](concrete(path)).set(
    'Content-Type',
    'application/json',
  );

/** Open to signed-out visitors on purpose (each is rate-limited or read-only public data). */
const PUBLIC = [
  /^\/api\/v1\/webhooks\/(paystack|vtpass)$/, // signature-checked
  /^\/api\/v1\/csp-report$/,
  /^\/internal\/cron\/:job$/, // CRON_SECRET, checked below
  /^\/(robots\.txt|sitemap\.xml|chat-widget)$/,
  // App-link files Apple and Google fetch to let site links open the app.
  /^\/\.well-known\/(assetlinks\.json|apple-app-site-association)$/,
  /^\/api\/v1\/(health|bootstrap|faqs|careers|contact|catalogue|waitlist|reviews|partners)$/,
  /^\/api\/v1\/careers\/:slug$/, // published openings only
  /^\/api\/v1\/careers\/:slug\/apply$/, // job applications (rate-limited)
  /^\/api\/v1\/gift-shop\/catalogue$/, // the gifts anyone can browse (no customer data)
  /^\/api\/v1\/blog(\/:slug)?$/, // published posts
  /^\/api\/v1\/(cms\/blocks\/:group|cms\/pages\/:slug|services\/pages|catalogue\/:code)$/,
  /^\/api\/v1\/content\/(placements|events)$/, // banners for visitors too
  /^\/api\/v1\/auth\/(csrf|config|signup|login|2fa\/verify|2fa\/resend|refresh|logout)$/,
  /^\/api\/v1\/auth\/google$/, // Google-signed ID token is the proof
  /^\/api\/v1\/auth\/passkey\/(options|login)$/, // the device's signed passkey is the proof
  /^\/api\/v1\/auth\/claim\/(start|confirm)$/, // the code emailed to the customer is the proof
  /^\/api\/v1\/auth\/password\/(forgot|reset)$/,
  /^\/api\/v1\/auth\/verify\/(email|phone)$/, // the code itself is the proof
  /^\/api\/v1\/reseller\//, // API key, checked below
  /^\/api\/v1\/integrations\/chat-orders$/, // chat orders key, tested in chat-orders.test.js
  /^\/api\/v1\/dev\/outbox$/, // test and development only; not mounted in production
];

let all;
beforeAll(() => {
  all = routes();
});
afterAll(() => db.destroy());

describe('access control across every route', () => {
  it('finds the routes', () => {
    expect(all.length).toBeGreaterThan(200);
  });

  it('signed-out visitors get 401 everywhere except the public list', async () => {
    const leaks = [];
    for (const r of all.filter((x) => !PUBLIC.some((p) => p.test(x.path)))) {
      const res = await call(request(app), r);
      if (res.status !== 401) leaks.push(`${r.method.toUpperCase()} ${r.path} → ${res.status}`);
    }
    expect(leaks).toEqual([]);
  });

  it('customers get 403 on every admin route', async () => {
    const { c } = await customer();
    const leaks = [];
    for (const r of all.filter((x) => x.path.startsWith(`${A}/admin/`))) {
      const res = await c[r.method === 'delete' ? 'del' : r.method](
        concrete(r.path),
        r.method === 'get' ? undefined : {},
      );
      if (res.status !== 403) leaks.push(`${r.method.toUpperCase()} ${r.path} → ${res.status}`);
    }
    expect(leaks).toEqual([]);
  });

  it('reseller endpoints refuse requests without a valid key', async () => {
    const leaks = [];
    for (const r of all.filter((x) => x.path.startsWith(`${A}/reseller/`))) {
      const res = await call(request(app), r).set('X-API-Key', 'nk_000000000000_bogus');
      if (res.status !== 401) leaks.push(`${r.method.toUpperCase()} ${r.path} → ${res.status}`);
    }
    expect(leaks).toEqual([]);
  });

  it('the cron endpoint needs the secret', async () => {
    expect((await request(app).post('/internal/cron/requery')).status).toBe(401);
    expect(
      (await request(app).post('/internal/cron/requery').set('Authorization', 'Bearer wrong'))
        .status,
    ).toBe(401);
  });
});
