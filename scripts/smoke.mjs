/**
 * Smoke test for a deployed site (staging or live). Read-only: it never signs in, buys or
 * writes anything except a CSP-free GET of public pages, so it is safe against production.
 *   node scripts/smoke.mjs https://staging.thenineenergy.com
 *   node scripts/smoke.mjs http://127.0.0.1:4300 --site https://staging.thenineenergy.com
 *     (--site: the public address the app was configured with, when you test it from elsewhere)
 * Exits non-zero if any check fails.
 */
const base = (process.argv[2] || process.env.SMOKE_URL || '').replace(/\/$/, '');
if (!/^https?:\/\//.test(base)) {
  console.error('Usage: node scripts/smoke.mjs https://your-site');
  process.exit(2);
}
const siteArg = process.argv.indexOf('--site');
const site = siteArg > 0 ? process.argv[siteArg + 1] : base;
const https = base.startsWith('https://');
const results = [];
const check = async (name, fn) => {
  try {
    const note = await fn();
    results.push({ ok: true, name, note });
  } catch (err) {
    results.push({ ok: false, name, note: err.message });
  }
};
const must = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const get = (path, init) => fetch(`${base}${path}`, { redirect: 'manual', ...init });

let home = '';
await check('health: database up', async () => {
  const res = await get('/api/v1/health');
  const body = await res.json();
  must(res.status === 200 && body.checks?.database?.status === 'up', `status ${res.status}`);
  return `vtpass ${body.checks.vtpass?.status}, jobs ${body.checks.jobs?.status}, ${body.checks.jobs?.awaitingRequery ?? '?'} awaiting requery`;
});
await check('home page renders with security headers', async () => {
  const res = await get('/');
  home = await res.text();
  must(res.status === 200, `status ${res.status}`);
  must(/<div id="root">/.test(home), 'not the app shell');
  const csp = res.headers.get('content-security-policy') || '';
  must(
    /default-src 'self'/.test(csp) && !/script-src[^;]*unsafe-inline/.test(csp),
    'CSP missing or weak',
  );
  must(res.headers.get('x-content-type-options') === 'nosniff', 'nosniff missing');
  must(!res.headers.get('x-powered-by'), 'x-powered-by exposed');
  if (https)
    must(/max-age=\d{7,}/.test(res.headers.get('strict-transport-security') || ''), 'HSTS missing');
  must(home.includes('"@type":"Organization"'), 'structured data missing');
});
if (https)
  await check('plain http redirects to https', async () => {
    const res = await fetch(base.replace('https://', 'http://'), { redirect: 'manual' });
    must([301, 302, 307, 308].includes(res.status), `status ${res.status}`);
    must((res.headers.get('location') || '').startsWith('https://'), 'not redirected to https');
  });
await check('SEO files point at this site', async () => {
  const host = new URL(site).host;
  const robots = await (await get('/robots.txt')).text();
  const sitemap = await (await get('/sitemap.xml')).text();
  must(robots.includes(host), 'robots.txt has another host (APP_URL?)');
  must(sitemap.includes(host) && sitemap.includes('/services/'), 'sitemap wrong');
});
await check('installable app files', async () => {
  const m = await get('/manifest.webmanifest');
  must(m.status === 200 && (await m.json()).short_name, 'manifest missing');
  const sw = await get('/sw.js');
  must(
    sw.status === 200 && sw.headers.get('cache-control') === 'no-cache',
    'sw.js missing or cached',
  );
});
await check('built assets are cached long-term, no source maps', async () => {
  const js = home.match(/\/assets\/[\w.-]+\.js/)?.[0];
  must(js, 'no script in page');
  const res = await get(js);
  must(
    res.status === 200 && /immutable/.test(res.headers.get('cache-control') || ''),
    'asset caching',
  );
  must((await get(`${js}.map`)).status === 404, 'source map is public');
});
await check('public API answers', async () => {
  const res = await get('/api/v1/bootstrap');
  must(res.status === 200 && (await res.json()).site?.name, `status ${res.status}`);
});
await check('private API needs sign-in', async () => {
  for (const p of ['/api/v1/auth/me', '/api/v1/wallet', '/api/v1/admin/users'])
    must((await get(p)).status === 401, `${p} not 401`);
});
await check('development tools are not exposed', async () => {
  for (const p of ['/api/v1/dev/outbox', '/dev/components'])
    must(
      (await get(p)).status === 404 || !(await (await get(p)).text()).includes('outbox'),
      `${p} reachable`,
    );
  for (const p of ['/.env', '/.git/config', '/package.json', '/apps/api/.env'])
    must(
      !/DB_PASSWORD|repositoryformatversion|"workspaces"/.test(await (await get(p)).text()),
      `${p} leaks`,
    );
});
await check('session cookies are protected', async () => {
  const res = await get('/api/v1/auth/csrf');
  const cookie = res.headers.get('set-cookie') || '';
  must(/SameSite=Lax/i.test(cookie), 'SameSite missing');
  if (https) must(/;\s*Secure/i.test(cookie), 'Secure flag missing');
});
await check('signed-in pages load (app shell)', async () => {
  for (const p of ['/app', '/admin', '/login', '/services/electricity'])
    must((await get(p)).status === 200, `${p} not 200`);
});

for (const r of results)
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.note ? `  (${r.note})` : ''}`);
const failed = results.filter((r) => !r.ok).length;
console.log(
  failed
    ? `\n${failed} check(s) failed.`
    : `\nAll ${results.length} checks passed against ${base}.`,
);
process.exit(failed ? 1 : 0);
