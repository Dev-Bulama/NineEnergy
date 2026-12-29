import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { invalidateContentCache } from '../../src/services/content.js';

const db = createDb();
let distDir;
let app;

beforeAll(() => {
  // Minimal fake SPA build so the HTML/SEO path can be exercised without a Vite build.
  distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nine-dist-'));
  fs.writeFileSync(
    path.join(distDir, 'index.html'),
    '<!doctype html><html><head><!--seo:start--><title>x</title><!--seo:end--></head><body><div id="root"></div><!--data--></body></html>',
  );
  app = createApp({ db, webDistDir: distDir });
});

afterAll(async () => {
  fs.rmSync(distDir, { recursive: true, force: true });
  await db.destroy();
});

describe('public content API', () => {
  it('GET /bootstrap returns content version and public site info only', async () => {
    const res = await request(app).get('/api/v1/bootstrap');
    expect(res.status).toBe(200);
    expect(res.body.contentVersion).toBeGreaterThanOrEqual(1);
    expect(res.body.site.name).toBe('The Nine Energy');
    expect(res.body.site.contact.email).toContain('@');
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.headers.etag).toBeTruthy();
  });

  it('GET /cms/blocks/landing returns all landing sections', async () => {
    const res = await request(app).get('/api/v1/cms/blocks/landing');
    expect(res.status).toBe(200);
    expect(res.body.hero.titleTop).toBe('The Nine Energy');
    expect(['A', 'B']).toContain(res.body.hero.style);
    expect(res.body.services).toHaveLength(6);
    expect(res.body.trust.ribbon.title).toBe('Trusted by Millions');
    expect(res.body.steps.steps).toHaveLength(3);
    expect(res.body.why.items).toHaveLength(3);
    expect(res.body.testimonials.items).toEqual([]); // no fake reviews seeded
  });

  it('rejects unknown block groups', async () => {
    expect((await request(app).get('/api/v1/cms/blocks/secrets')).status).toBe(404);
  });

  it('unpublished blocks are hidden; edits are reflected after cache invalidation', async () => {
    await db('cms_blocks').where({ key: 'landing.why' }).update({ is_published: false });
    invalidateContentCache();
    const res = await request(app).get('/api/v1/cms/blocks/landing');
    expect(res.body.why).toBeUndefined();
    await db('cms_blocks').where({ key: 'landing.why' }).update({ is_published: true });
    invalidateContentCache();
  });

  it('GET /cms/pages/:slug returns structured body; 404 for unknown or invalid slugs', async () => {
    const about = await request(app).get('/api/v1/cms/pages/about');
    expect(about.status).toBe(200);
    expect(Array.isArray(about.body.body)).toBe(true);
    const terms = await request(app).get('/api/v1/cms/pages/terms');
    expect(terms.body.body.some((b) => b.type === 'notice')).toBe(false); // final, not a draft
    expect((await request(app).get('/api/v1/cms/pages/nope')).status).toBe(404);
    expect((await request(app).get('/api/v1/cms/pages/..%2Fetc')).status).toBe(404);
  });

  it('GET /services/pages and /faqs', async () => {
    const svc = await request(app).get('/api/v1/services/pages');
    expect(svc.body.map((s) => s.slug)).toEqual(
      expect.arrayContaining(['electricity', 'data', 'airtime', 'gas', 'oil', 'tv']),
    );
    const faqs = await request(app).get('/api/v1/faqs');
    expect(faqs.body.length).toBeGreaterThanOrEqual(5);
    expect(faqs.body[0]).toHaveProperty('question');
  });
});

describe('POST /contact', () => {
  const valid = {
    name: 'Ada Obi',
    email: 'ada@example.com',
    phone: '08012345678',
    subject: 'Token not received',
    message: 'I bought a token but did not get it.',
  };

  it('stores a valid message', async () => {
    const res = await request(app).post('/api/v1/contact').send(valid);
    expect(res.status).toBe(201);
    const row = await db('contact_messages').where({ email: 'ada@example.com' }).first();
    expect(row.subject).toBe('Token not received');
    expect(row.status).toBe('new');
  });

  it('validates input with field errors', async () => {
    const res = await request(app)
      .post('/api/v1/contact')
      .send({ ...valid, email: 'bad', message: 'short' });
    expect(res.status).toBe(422);
    const fields = Object.keys(res.body.error.details.fields);
    expect(fields).toEqual(expect.arrayContaining(['email', 'message']));
  });

  it('silently drops honeypot submissions', async () => {
    const before = await db('contact_messages').count({ n: '*' });
    const res = await request(app)
      .post('/api/v1/contact')
      .send({ ...valid, website: 'http://spam' });
    expect([202, 422]).toContain(res.status);
    const after = await db('contact_messages').count({ n: '*' });
    expect(Number(after[0].n)).toBe(Number(before[0].n));
  });
});

describe('SEO', () => {
  it('injects per-route title/description/canonical/OG into the SPA shell', async () => {
    const res = await request(app).get('/services/electricity');
    expect(res.status).toBe(200);
    expect(res.text).toContain('<title>Electricity Tokens | The Nine Energy</title>');
    expect(res.text).toContain('rel="canonical" href="http://localhost:5173/services/electricity"');
    expect(res.text).toContain('property="og:title"');
    expect(res.text).not.toContain('<!--seo:start-->');
  });

  it('describes the organisation to search engines on the home page, with absolute URLs', async () => {
    const home = await request(app).get('/');
    const m = home.text.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    expect(m).toBeTruthy();
    const [org, site] = JSON.parse(m[1]);
    expect(org).toMatchObject({
      '@type': 'Organization',
      name: 'The Nine Energy',
      url: 'http://localhost:5173/',
    });
    expect(org.logo).toBe('http://localhost:5173/brand/icon-512.png');
    expect(site['@type']).toBe('WebSite');
    expect((await request(app).get('/services/electricity')).text).not.toContain('ld+json');
  });

  it('answers 404 for missing files instead of the app page', async () => {
    fs.mkdirSync(path.join(distDir, 'assets'), { recursive: true });
    for (const p of ['/assets/index-old.js', '/assets/index-old.js.map', '/logo-missing.png'])
      expect((await request(app).get(p)).status, p).toBe(404);
    expect((await request(app).get('/app/transactions/TXN-1')).status).toBe(200);
  });

  it('serves the app manifest and service worker without long caching', async () => {
    fs.writeFileSync(path.join(distDir, 'sw.js'), '// sw');
    fs.writeFileSync(path.join(distDir, 'manifest.webmanifest'), '{}');
    const sw = await request(app).get('/sw.js');
    expect(sw.status).toBe(200);
    expect(sw.headers['cache-control']).toBe('no-cache');
    expect((await request(app).get('/manifest.webmanifest')).headers['cache-control']).toBe(
      'no-cache',
    );
  });

  it('embeds first-render data for public pages but not for private areas', async () => {
    const home = await request(app).get('/');
    const m = home.text.match(
      /<script id="__NINE_DATA__" type="application\/json">([\s\S]*?)<\/script>/,
    );
    expect(m).toBeTruthy();
    const data = JSON.parse(m[1]);
    expect(data['blocks:landing'].hero.titleTop).toBe('The Nine Energy');
    expect(data.bootstrap.site.name).toBe('The Nine Energy');
    const faqs = await request(app).get('/faqs');
    expect(faqs.text).toContain('"faqs":[');
    expect((await request(app).get('/admin')).text).not.toContain('__NINE_DATA__');
  });

  it('home preloads the active hero image', async () => {
    const res = await request(app).get('/');
    expect(res.text).toMatch(/<link rel="preload" as="image" href="\/img\/hero-[ab]\.webp"/);
  });

  it('uses CMS SEO fields for CMS pages and noindex for private areas', async () => {
    expect((await request(app).get('/about')).text).toContain(
      '<title>About Us | The Nine Energy</title>',
    );
    expect((await request(app).get('/app/dashboard')).text).toContain('content="noindex,nofollow"');
  });

  it('escapes CMS values in meta tags', async () => {
    await db('cms_pages')
      .where({ slug: 'about' })
      .update({ seo_title: '"><script>alert(1)</script>' });
    invalidateContentCache();
    const res = await request(app).get('/about');
    expect(res.text).not.toContain('<script>alert(1)</script>');
    expect(res.text).toContain('&quot;&gt;&lt;script&gt;');
    await db('cms_pages')
      .where({ slug: 'about' })
      .update({ seo_title: 'About Us | The Nine Energy' });
    invalidateContentCache();
  });

  it('serves sitemap.xml and robots.txt', async () => {
    const sm = await request(app).get('/sitemap.xml');
    expect(sm.headers['content-type']).toContain('xml');
    expect(sm.text).toContain('<loc>http://localhost:5173/services/gas</loc>');
    const robots = await request(app).get('/robots.txt');
    expect(robots.text).toContain('Disallow: /admin');
    expect(robots.text).toContain('Sitemap: http://localhost:5173/sitemap.xml');
  });
});
