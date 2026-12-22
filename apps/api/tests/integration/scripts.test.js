import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import request from 'supertest';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { getSetting, setSetting } from '../../src/services/settings.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nine-scripts-'));
fs.writeFileSync(
  path.join(distDir, 'index.html'),
  '<!doctype html><html><head><!--seo:start--><title>x</title><!--seo:end--></head><body><div id="root"></div><!--data--></body></html>',
);
const app = createApp({ db, webDistDir: distDir });
const { customer, staff, lastAudit } = fixtures(db, app);

const INLINE = 'window.__chat = { id: "abc$1" };';
const hash = `'sha256-${crypto.createHash('sha256').update(INLINE).digest('base64')}'`;
const chatbot = (over = {}) => ({
  name: 'Tawk chat',
  kind: 'chatbot',
  code: `<script>${INLINE}</script>\n<script async src="https://embed.tawk.to/abc/default"></script>`,
  position: 'body',
  surfaces: { public: true, app: true, admin: false, mobile: true },
  cspDomains: ['wss://*.tawk.to', 'va.tawk.to'],
  enabled: true,
  ...over,
});
const analytics = (over = {}) => ({
  name: 'Google Analytics',
  kind: 'analytics',
  code: '<script async src="https://www.googletagmanager.com/gtag/js?id=G-TEST"></script>',
  position: 'head',
  surfaces: { public: true, app: false, admin: false },
  cspDomains: ['https://www.google-analytics.com'],
  enabled: true,
  ...over,
});
const policy = (res, dir) =>
  (res.headers['content-security-policy'].match(new RegExp(`${dir} ([^;]*)`)) || [])[1] || '';

let admin;
let chatBefore;
beforeAll(async () => {
  await db('site_scripts').del();
  await db('csp_reports').del();
  chatBefore = await getSetting(db, 'chat');
  admin = await staff(['super_admin']);
});

afterAll(async () => {
  await db('site_scripts').del();
  await db('csp_reports').del();
  await setSetting(db, 'chat', chatBefore);
  fs.rmSync(distDir, { recursive: true, force: true });
  await db.destroy();
});

describe('chatbot and scripts', () => {
  it('only Super Admin manages scripts; no other role can be given the permission', async () => {
    const editor = await staff(['content_manager']);
    expect((await editor.c.get(`${A}/admin/scripts`)).status).toBe(403);
    const adminRole = await staff(['admin']);
    expect((await adminRole.c.post(`${A}/admin/scripts`, chatbot())).status).toBe(403);
    expect((await (await customer()).c.get(`${A}/admin/scripts`)).status).toBe(403);

    const role = await admin.c.post(`${A}/admin/roles`, {
      name: `scripts_${Date.now() % 1e6}`,
      label: 'Script editors',
      permissions: ['dashboard.view', 'scripts.manage'],
    });
    expect(role.status).toBe(422);
    expect(role.body.error.details.fields.permissions).toMatch(/Super Admin/);
    const catalogue = (await admin.c.get(`${A}/admin/roles`)).body;
    expect(JSON.stringify(catalogue.permissions)).not.toContain('scripts.manage');

    const list = await admin.c.get(`${A}/admin/scripts`);
    expect(list.status).toBe(200);
    expect(list.body.items).toEqual([]);
    expect(list.body.scriptFreePages.join(' ')).toMatch(/PIN/);
  });

  it('checks the snippet and the allow-list', async () => {
    const bad = async (over) =>
      (await admin.c.post(`${A}/admin/scripts`, analytics(over))).body.error?.details?.fields;
    expect((await bad({ code: 'gtag("config", "G-1")' })).code).toMatch(/including its <script>/);
    expect((await bad({ code: '<script>x()' })).code).toMatch(/matching <\/script>/);
    expect((await bad({ code: '<img src="https://x.io/p.gif" onload="go()">' })).code).toMatch(
      /event handlers/,
    );
    expect((await bad({ code: '<script src="http://x.io/a.js"></script>' })).code).toMatch(/https/);
    expect((await bad({ code: '<html><body><script></script></body></html>' })).code).toMatch(
      /whole page/,
    );
    expect((await bad({ cspDomains: ['*'] })).cspDomains).toMatch(/https:\/\//);
    expect((await bad({ cspDomains: ['ftp://x.io'] })).cspDomains).toMatch(/https:\/\//);
  });

  it('accepts the snippet base64-encoded, as the admin page sends it (firewall-safe)', async () => {
    const { code, ...rest } = analytics({ name: 'Encoded pixel', enabled: false });
    const made = await admin.c.post(`${A}/admin/scripts`, {
      ...rest,
      codeBase64: Buffer.from(code, 'utf8').toString('base64'),
    });
    expect(made.status).toBe(201);
    expect(made.body.code).toBe(code);
    // No raw <script> in what the browser sent.
    expect(JSON.stringify({ codeBase64: Buffer.from(code).toString('base64') })).not.toMatch(
      /<script/i,
    );
    await admin.c.del(`${A}/admin/scripts/${made.body.id}`);
  });

  it('adds, edits, switches off and deletes scripts, all audited', async () => {
    const made = await admin.c.post(`${A}/admin/scripts`, chatbot());
    expect(made.status).toBe(201);
    expect(made.body.cspDomains).toEqual(['wss://*.tawk.to', 'https://va.tawk.to']);
    expect(made.body.detected).toEqual({ inline: 1, sources: ['https://embed.tawk.to'] });
    const row = await db('site_scripts').where({ public_id: made.body.id }).first('id');
    expect(Number((await lastAudit('script.create', row.id)).actor_id)).toBe(admin.id);

    // Only one chatbot at a time.
    const second = await admin.c.post(`${A}/admin/scripts`, chatbot({ name: 'Crisp' }));
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('CHATBOT_EXISTS');

    // The mobile chat page only applies to the chatbot.
    const ga = await admin.c.post(
      `${A}/admin/scripts`,
      analytics({ surfaces: { public: true, app: false, admin: false, mobile: true } }),
    );
    expect(ga.body.surfaces.mobile).toBe(false);

    const edited = await admin.c.put(
      `${A}/admin/scripts/${ga.body.id}`,
      analytics({ name: 'GA4' }),
    );
    expect(edited.body.name).toBe('GA4');
    const log = await lastAudit('script.update');
    expect(JSON.parse(log.before).name).toBe('Google Analytics');
    expect(JSON.parse(log.after).name).toBe('GA4');

    const off = await admin.c.post(`${A}/admin/scripts/${ga.body.id}/enabled`, { enabled: false });
    expect(off.body.enabled).toBe(false);
    expect(await lastAudit('script.disable')).toBeTruthy();
    expect(
      (await admin.c.post(`${A}/admin/scripts/${ga.body.id}/enabled`, { enabled: false })).status,
    ).toBe(409);
    expect(
      (await admin.c.post(`${A}/admin/scripts/${ga.body.id}/enabled`, { enabled: true })).status,
    ).toBe(200);
    expect(await lastAudit('script.enable')).toBeTruthy();

    const temp = await admin.c.post(
      `${A}/admin/scripts`,
      analytics({ name: 'Old pixel', enabled: false }),
    );
    expect((await admin.c.del(`${A}/admin/scripts/${temp.body.id}`)).status).toBe(204);
    expect(await db('site_scripts').where({ public_id: temp.body.id }).first()).toBeUndefined();
    expect(JSON.parse((await lastAudit('script.delete')).before).name).toBe('Old pixel');
  });

  it('holds analytics back until the visitor accepts cookies; chat needs no consent', async () => {
    for (const cookie of [undefined, 'nine_consent=essential']) {
      const req = request(app).get('/');
      const res = cookie ? await req.set('Cookie', cookie) : await req;
      expect(res.text).not.toContain('googletagmanager');
      expect(policy(res, 'script-src')).not.toContain('googletagmanager');
      expect(res.text).toContain('https://embed.tawk.to/abc/default');
      const note = JSON.parse(
        res.text.match(/<meta name="nine-scripts" content="([^"]*)"/)[1].replace(/&quot;/g, '"'),
      );
      expect(note.consent).toBe(true);
    }
    const yes = await request(app).get('/').set('Cookie', 'other=1; nine_consent=all');
    expect(yes.text).toContain('googletagmanager');
  });

  it('puts scripts on the pages they are switched on for, with a matching security policy', async () => {
    const home = await request(app).get('/').set('Cookie', 'nine_consent=all');
    expect(home.text).toContain(INLINE); // `$1` kept as typed
    expect(home.text).toContain('https://embed.tawk.to/abc/default');
    // Head scripts in <head>, body scripts before </body>.
    const headEnd = home.text.indexOf('</head>');
    expect(home.text.indexOf('googletagmanager')).toBeLessThan(headEnd);
    expect(home.text.indexOf(INLINE)).toBeGreaterThan(headEnd);
    expect(policy(home, 'script-src')).toContain(hash);
    expect(policy(home, 'script-src')).toContain('https://embed.tawk.to');
    expect(policy(home, 'script-src')).toContain('https://www.googletagmanager.com');
    expect(policy(home, 'connect-src')).toContain('wss://*.tawk.to');
    expect(policy(home, 'script-src')).not.toMatch(/unsafe-inline|unsafe-eval|\*(?!\.)/);
    const note = JSON.parse(
      home.text.match(/<meta name="nine-scripts" content="([^"]*)"/)[1].replace(/&quot;/g, '"'),
    );
    expect(note.doc).toBe('public');
    expect(note.chat).toBe(true);
    expect(note.fp.public).not.toBe('');
    expect(note.fp.app).not.toBe(note.fp.public); // the dashboard only has the chatbot
    expect(note.fp.admin).toBe('');

    const dash = await request(app).get('/app/services').set('Cookie', 'nine_consent=all');
    expect(dash.text).toContain(INLINE);
    expect(dash.text).not.toContain('googletagmanager');

    // The admin panel is off by default.
    const adminPage = await request(app).get('/admin/content');
    expect(adminPage.text).not.toContain(INLINE);
    expect(policy(adminPage, 'script-src')).not.toContain('sha256');

    // Never on sign-in, payment, PIN, receipt or ID pages: no code and a strict policy.
    for (const p of [
      '/login',
      '/signup',
      '/admin/login',
      '/reset-password',
      '/app/buy/airtime',
      '/app/wallet',
      '/app/scheduled',
      '/app/transactions/NE-123',
      '/app/settings/security',
      '/app/settings/verification',
      '/admin/users/abc',
    ]) {
      const res = await request(app).get(p);
      expect(res.text, p).not.toContain('embed.tawk.to');
      expect(res.text, p).not.toContain('googletagmanager');
      expect(policy(res, 'script-src'), p).not.toMatch(/sha256|tawk|googletag/);
    }

    // API responses keep the base policy.
    const api = await request(app).get(`${A}/bootstrap`);
    expect(policy(api, 'script-src')).not.toContain('tawk');
  });

  it('hosts the chatbot for the mobile apps and tells them where it is', async () => {
    const page = await request(app).get('/chat-widget');
    expect(page.status).toBe(200);
    expect(page.headers['cache-control']).toBe('no-store');
    expect(page.text).toContain(INLINE);
    expect(page.text).not.toContain('googletagmanager'); // only the chatbot
    expect(policy(page, 'script-src')).toContain(hash);
    expect((await request(app).get(`${A}/bootstrap`)).body.chat.url).toMatch(/\/chat-widget$/);

    // An admin-set chat page wins.
    const set = await admin.c.put(`${A}/admin/scripts/chat`, {
      url: 'https://chat.example.com/nine',
    });
    expect(set.status).toBe(200);
    expect(await lastAudit('chat.update')).toBeTruthy();
    expect((await request(app).get(`${A}/bootstrap`)).body.chat.url).toBe(
      'https://chat.example.com/nine',
    );
    const http = await admin.c.put(`${A}/admin/scripts/chat`, { url: 'http://chat.example.com' });
    expect(http.body.error.details.fields.url).toMatch(/https/);
    await admin.c.put(`${A}/admin/scripts/chat`, { url: null });

    // Chatbot off: no hosted page, no chat address.
    const bot = await db('site_scripts').where({ kind: 'chatbot' }).first('public_id');
    await admin.c.post(`${A}/admin/scripts/${bot.public_id}/enabled`, { enabled: false });
    expect((await request(app).get('/chat-widget')).status).toBe(404);
    expect((await request(app).get(`${A}/bootstrap`)).body.chat.url).toBeNull();
    expect((await request(app).get('/')).text).not.toContain(INLINE);
  });

  it('records what the security policy blocked, for the admin to see', async () => {
    expect(policy(await request(app).get('/'), 'report-uri')).toBe(`${A}/csp-report`);
    const report = (blocked, directive = 'script-src-elem', doc = 'https://nine.test/app?x=1') =>
      request(app)
        .post(`${A}/csp-report`)
        .set('Content-Type', 'application/csp-report')
        .send(
          JSON.stringify({
            'csp-report': {
              'document-uri': doc,
              'blocked-uri': blocked,
              'effective-directive': directive,
            },
          }),
        );
    expect((await report('https://cdn.widget.io/a/b.js?k=secret')).status).toBe(204);
    await report('https://cdn.widget.io/other.js');
    await report('inline');
    await report('chrome-extension://abcdef/x.js'); // ignored
    // Reporting API format too.
    await request(app)
      .post(`${A}/csp-report`)
      .set('Content-Type', 'application/reports+json')
      .send(
        JSON.stringify([
          {
            type: 'csp-violation',
            body: {
              documentURL: 'https://nine.test/',
              blockedURL: 'wss://socket.widget.io/ws',
              effectiveDirective: 'connect-src',
            },
          },
        ]),
      );
    expect((await request(app).post(`${A}/csp-report`).send('nonsense')).status).toBe(204);

    const { reports } = (await admin.c.get(`${A}/admin/scripts`)).body;
    const by = Object.fromEntries(reports.map((r) => [`${r.directive} ${r.blocked}`, r]));
    expect(by['script-src-elem https://cdn.widget.io']).toMatchObject({ count: 2, page: '/app' });
    expect(by['script-src-elem inline'].count).toBe(1);
    expect(by['connect-src wss://socket.widget.io']).toBeTruthy();
    expect(JSON.stringify(reports)).not.toMatch(/secret|extension/);

    expect((await admin.c.del(`${A}/admin/csp-reports`)).status).toBe(204);
    expect(await lastAudit('csp.reports.clear')).toBeTruthy();
    expect((await admin.c.del(`${A}/admin/csp-reports`)).status).toBe(409);
  });
});

describe('one-line provider widgets (e.g. <script src=…/widget.js data-bot=…>)', () => {
  const ZATAI =
    '<script src="https://zatai.example.ng/widget.js" data-bot="01M9T7KTNK8R44G9VZB49TQCXH" async></script>';
  let id;

  it('lets the widget reach its own server: API, live-chat socket, frame, styles, images, fonts', async () => {
    await db('site_scripts').del();
    const res = await admin.c.post(`${A}/admin/scripts`, chatbot({ code: ZATAI, cspDomains: [] }));
    expect(res.status).toBe(201);
    id = res.body.id;
    const page = await request(app).get('/');
    expect(policy(page, 'script-src')).toContain('https://zatai.example.ng');
    expect(policy(page, 'connect-src')).toContain('https://zatai.example.ng');
    expect(policy(page, 'connect-src')).toContain('wss://zatai.example.ng');
    for (const dir of ['frame-src', 'img-src', 'style-src', 'font-src', 'media-src'])
      expect(policy(page, dir)).toContain('https://zatai.example.ng');
    // …and nothing else.
    expect(policy(page, 'connect-src')).not.toContain('other');
  });

  it('allows a blocked address in one step, audited, and drops it from the blocked list', async () => {
    await request(app)
      .post(`${A}/csp-report`)
      .set('Content-Type', 'application/csp-report')
      .send({
        'csp-report': {
          'document-uri': 'https://site.test/faqs',
          'blocked-uri': 'https://api.zatai-cdn.example.ng/v1/socket',
          'effective-directive': 'connect-src',
        },
      });
    expect((await admin.c.get(`${A}/admin/scripts`)).body.reports.map((r) => r.blocked)).toContain(
      'https://api.zatai-cdn.example.ng',
    );

    const res = await admin.c.post(`${A}/admin/scripts/${id}/allow`, {
      address: 'https://api.zatai-cdn.example.ng',
    });
    expect(res.status).toBe(200);
    expect(res.body.cspDomains).toEqual(['https://api.zatai-cdn.example.ng']);
    expect(await lastAudit('script.allow')).toBeTruthy();
    expect((await admin.c.get(`${A}/admin/scripts`)).body.reports).toEqual([]);
    expect(policy(await request(app).get('/'), 'connect-src')).toContain(
      'https://api.zatai-cdn.example.ng',
    );
    // Again: no duplicate.
    const again = await admin.c.post(`${A}/admin/scripts/${id}/allow`, {
      address: 'https://api.zatai-cdn.example.ng/',
    });
    expect(again.body.cspDomains).toHaveLength(1);
  });

  it('refuses insecure or non-address entries, and non-super-admins', async () => {
    for (const address of ['http://insecure.example.ng', 'inline', 'eval', 'data:'])
      expect((await admin.c.post(`${A}/admin/scripts/${id}/allow`, { address })).status).toBe(422);
    const support = await staff(['support']);
    expect(
      (await support.c.post(`${A}/admin/scripts/${id}/allow`, { address: 'https://a.example.ng' }))
        .status,
    ).toBe(403);
  });
});
