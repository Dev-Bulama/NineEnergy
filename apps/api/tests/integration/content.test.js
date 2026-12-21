import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { describe, it, expect, afterAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { bus } from '../../src/notifications/index.js';
import { getSetting } from '../../src/services/settings.js';
import { MEDIA_DIR } from '../../src/catalogue/importer.js';
import { browser } from './helpers/client.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { customer, staff, lastAudit } = fixtures(db, app);

afterAll(async () => {
  await db.destroy();
});

const png = async (width = 1200, height = 600) =>
  (
    await sharp({
      create: { width, height, channels: 4, background: { r: 255, g: 195, b: 0, alpha: 1 } },
    })
      .png()
      .toBuffer()
  ).toString('base64');

let editor;
let image;
const base = (over = {}) => ({
  type: 'popup',
  name: 'Christmas flyer',
  placement: 'home',
  title: 'Top up more, save more',
  body: '5% bonus on data this week.',
  ctaText: 'Buy data',
  ctaLink: 'service:data',
  image: image.key,
  imageWidth: image.width,
  imageHeight: image.height,
  imageAlt: 'Data offer',
  platforms: ['web', 'ios', 'android'],
  audience: { kind: 'all' },
  frequency: { kind: 'always' },
  dismissible: true,
  allowNeverAgain: true,
  priority: 0,
  ...over,
});
const feed = async (c, platform = 'web') =>
  (await c.get(`${A}/content/placements?platform=${platform}`)).body;
const ids = (list = []) => list.map((b) => b.id);

describe('content engine', () => {
  it('stores banner images resized for web and mobile, and rejects bad files', async () => {
    editor = await staff(['content_manager']);
    const up = await editor.c.post(`${A}/admin/banners/images`, {
      contentBase64: await png(2400, 1200),
      fileName: 'flyer.png',
    });
    expect(up.status).toBe(201);
    image = up.body.image;
    expect(image).toMatchObject({ width: 1600, height: 800 });
    expect(image.urls.web).toBe(`/media/${image.key}/1600.webp`);
    for (const f of ['1600.webp', '1600.jpg', '900.webp', '900.jpg'])
      expect(fs.existsSync(path.join(MEDIA_DIR, image.key, f))).toBe(true);
    expect((await sharp(path.join(MEDIA_DIR, image.key, '900.webp')).metadata()).width).toBe(900);
    expect(await lastAudit('banner.image_upload', image.key)).toBeTruthy();

    const text = await editor.c.post(`${A}/admin/banners/images`, {
      contentBase64: Buffer.from('<svg onload=alert(1)>').toString('base64'),
    });
    expect(text.status).toBe(422);
    const tiny = await editor.c.post(`${A}/admin/banners/images`, {
      contentBase64: await png(120, 40),
    });
    expect(tiny.body.error.details.fields.image).toMatch(/at least 300/);

    const sup = await staff(['support']);
    expect((await sup.c.get(`${A}/admin/banners`)).status).toBe(403);
  });

  it('validates banners by type', async () => {
    const bad = async (over) =>
      (await editor.c.post(`${A}/admin/banners`, base(over))).body.error?.details?.fields;
    expect(await bad({ placement: 'landing' })).toHaveProperty('placement');
    expect(await bad({ ctaLink: 'javascript:alert(1)' })).toHaveProperty('ctaLink');
    expect(await bad({ ctaLink: null })).toHaveProperty('ctaLink');
    expect(await bad({ type: 'marquee', body: null, image: null })).toHaveProperty('body');
    expect(await bad({ type: 'hero', placement: 'landing', image: null })).toHaveProperty('image');
    expect(await bad({ image: 'banners/../../etc' })).toHaveProperty('image');
    expect(
      await bad({ startsAt: '2027-01-02T00:00:00+01:00', endsAt: '2027-01-01T00:00:00+01:00' }),
    ).toHaveProperty('endsAt');
    expect(
      await bad({ audience: { kind: 'users', userIds: ['nobody@example.com'] } }),
    ).toHaveProperty('audience');
    expect(await bad({ platforms: [] })).toHaveProperty('platforms');
  });

  it('publishes a pop-up to the right people and platforms, and pushes the change', async () => {
    const draft = await editor.c.post(`${A}/admin/banners`, base({ platforms: ['web'] }));
    expect(draft.status).toBe(201);
    expect(draft.body).toMatchObject({ state: 'draft', status: 'draft' });
    const u = await customer();
    expect(ids((await feed(u.c)).popups)).not.toContain(draft.body.id);

    const v0 = Number(await getSetting(db, 'content.version'));
    const pushed = [];
    const onContent = (c) => pushed.push(c);
    bus.on('content', onContent);
    const pub = await editor.c.post(`${A}/admin/banners/${draft.body.id}/status`, {
      status: 'published',
    });
    bus.off('content', onContent);
    expect(pub.body.state).toBe('live');
    expect(pushed).toEqual([{ version: v0 + 1 }]);
    expect(await lastAudit('banner.publish', draft.body.id)).toBeTruthy();

    const web = await feed(u.c);
    expect(web.version).toBe(v0 + 1);
    const p = web.popups.find((b) => b.id === draft.body.id);
    expect(p).toMatchObject({
      title: 'Top up more, save more',
      cta: { text: 'Buy data', kind: 'service', href: '/app/buy/data' },
      image: { web: image.urls.web, mobile: image.urls.mobile, alt: 'Data offer' },
    });
    // Staff-only fields never reach apps.
    expect(p).not.toHaveProperty('name');
    expect(p).not.toHaveProperty('audience');
    expect(ids((await feed(u.c, 'ios')).popups)).not.toContain(draft.body.id);
    // Visitors who aren't signed in never get dashboard pop-ups targeted at "all" accounts?
    // They do get "all" banners; pop-ups only render in the signed-in dashboard.
    const anon = browser(app);
    const res = await anon.get(`${A}/content/placements?platform=web`);
    expect(res.headers['cache-control']).toBe('public, max-age=60');

    // "Don't show again" hides it for that account only.
    await u.c.post(`${A}/content/events`, {
      platform: 'web',
      events: [{ bannerId: draft.body.id, type: 'never' }],
    });
    expect(ids((await feed(u.c)).popups)).not.toContain(draft.body.id);
    const other = await customer();
    expect(ids((await feed(other.c)).popups)).toContain(draft.body.id);
    await editor.c.post(`${A}/admin/banners/${draft.body.id}/status`, { status: 'archived' });
  });

  it('targets audiences and applies frequency caps and schedules', async () => {
    const fresh = await customer();
    const tier2 = await customer();
    await db('users').where({ id: tier2.id }).update({ kyc_tier: 2 });
    const make = async (over) =>
      (await editor.c.post(`${A}/admin/banners`, base({ publish: true, ...over }))).body;

    const once = await make({ name: 'Once', frequency: { kind: 'once' } });
    const tiers = await make({ name: 'Tier 2+', audience: { kind: 'tier', tiers: [2, 3] } });
    const vip = await make({
      name: 'VIP',
      audience: { kind: 'users', userIds: [tier2.email.toUpperCase()] },
    });
    const later = await make({
      name: 'Later',
      startsAt: new Date(Date.now() + 864e5).toISOString(),
    });
    expect(later.state).toBe('scheduled');
    expect(vip.audience).toEqual({ kind: 'users', userIds: [tier2.publicId] });

    let f = ids((await feed(fresh.c)).popups);
    expect(f).toContain(once.id);
    expect(f).not.toContain(tiers.id);
    expect(f).not.toContain(vip.id);
    expect(f).not.toContain(later.id);
    f = ids((await feed(tier2.c)).popups);
    expect(f).toEqual(expect.arrayContaining([tiers.id, vip.id]));

    // Shown once: after an impression it's gone for that customer.
    await fresh.c.post(`${A}/content/events`, {
      platform: 'web',
      events: [{ bannerId: once.id, type: 'impression' }],
    });
    expect(ids((await feed(fresh.c)).popups)).not.toContain(once.id);
    expect(ids((await feed(tier2.c)).popups)).toContain(once.id);

    for (const b of [once, tiers, vip, later])
      await editor.c.post(`${A}/admin/banners/${b.id}/status`, { status: 'archived' });
  });

  it('serves hero slides to visitors and remembers dismissed announcements', async () => {
    const hero = (
      await editor.c.post(
        `${A}/admin/banners`,
        base({ type: 'hero', placement: 'landing', name: 'Landing slide', publish: true }),
      )
    ).body;
    const bar = (
      await editor.c.post(
        `${A}/admin/banners`,
        base({
          type: 'announcement',
          placement: 'top',
          name: 'Maintenance notice',
          image: null,
          body: 'Electricity tokens may be slow tonight.',
          ctaText: null,
          ctaLink: null,
          style: { tone: 'warning' },
          publish: true,
        }),
      )
    ).body;
    const marquee = (
      await editor.c.post(
        `${A}/admin/banners`,
        base({
          type: 'marquee',
          placement: 'home',
          name: 'Ticker',
          image: null,
          title: null,
          body: 'Free delivery on gas this weekend',
          style: { speed: 'slow', background: '#FFC300', color: '#000000' },
          publish: true,
        }),
      )
    ).body;

    const anon = browser(app);
    const pub = (await anon.get(`${A}/content/placements?platform=web`)).body;
    expect(ids(pub.hero.landing)).toContain(hero.id);
    expect(ids(pub.announcements)).toContain(bar.id);
    expect(pub.marquee.find((m) => m.id === marquee.id).style).toEqual({
      speed: 'slow',
      background: '#FFC300',
      color: '#000000',
    });

    const u = await customer();
    await u.c.post(`${A}/content/events`, {
      platform: 'web',
      events: [{ bannerId: bar.id, type: 'dismiss' }],
    });
    expect(ids((await feed(u.c)).announcements)).not.toContain(bar.id);

    // Analytics: impressions, unique viewers, clicks and CTR per platform.
    const v = 'visitor-abc12345';
    await anon.post(`${A}/content/events`, {
      platform: 'web',
      visitorId: v,
      events: [
        { bannerId: hero.id, type: 'impression' },
        { bannerId: hero.id, type: 'impression' },
        { bannerId: hero.id, type: 'click' },
        { bannerId: hero.id, type: 'never' }, // ignored without an account
      ],
    });
    await u.c.post(`${A}/content/events`, {
      platform: 'ios',
      events: [{ bannerId: hero.id, type: 'impression' }],
    });
    const ar = await editor.c.get(`${A}/admin/banners/${hero.id}/analytics`);
    const a = ar.body;
    expect(ar.status).toBe(200);
    expect(a.totals).toMatchObject({ impressions: 3, viewers: 2, clicks: 1, ctr: 33.3 });
    expect(a.platforms.web).toMatchObject({ impressions: 2, viewers: 1, clicks: 1, ctr: 50 });
    expect(a.platforms.ios.impressions).toBe(1);
    expect(a.daily.at(-1)).toMatchObject({ impressions: 3, clicks: 1 });
    const list = (await editor.c.get(`${A}/admin/banners?type=hero`)).body.items;
    expect(list.find((b) => b.id === hero.id).stats).toEqual({
      impressions: 3,
      clicks: 1,
      ctr: 33.3,
    });

    const csv = await editor.c.get(`${A}/admin/banners/analytics.csv`);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text).toContain('Landing slide,hero,landing,web,2,1,1,50.0%,0');
    expect(await lastAudit('banner.analytics_export')).toBeTruthy();

    // Shown banners can't be deleted (keeps analytics); archive instead.
    expect((await editor.c.del(`${A}/admin/banners/${hero.id}`)).status).toBe(409);
    for (const b of [hero, bar, marquee])
      await editor.c.post(`${A}/admin/banners/${b.id}/status`, { status: 'archived' });
  });

  it('lets only the preview page be framed, and only by this site', async () => {
    const anon = browser(app);
    const page = await anon.get('/admin/content');
    expect(page.headers['x-frame-options']).toBe('DENY');
    expect(page.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    const preview = await anon.get('/preview/banner');
    expect(preview.headers['x-frame-options']).toBeUndefined();
    expect(preview.headers['content-security-policy']).toContain("frame-ancestors 'self'");
  });

  it('edits drafts, swaps images and deletes unused drafts', async () => {
    const d = (await editor.c.post(`${A}/admin/banners`, base({ name: 'Draft' }))).body;
    const second = (
      await editor.c.post(`${A}/admin/banners/images`, { contentBase64: await png(900, 900) })
    ).body.image;
    const edited = await editor.c.put(
      `${A}/admin/banners/${d.id}`,
      base({ name: 'Draft v2', image: second.key, priority: 5 }),
    );
    expect(edited.body).toMatchObject({ name: 'Draft v2', image: second.key, priority: 5 });
    expect(JSON.parse((await lastAudit('banner.update', d.id)).before).name).toBe('Draft');
    expect(
      (
        await editor.c.put(
          `${A}/admin/banners/${d.id}`,
          base({ type: 'hero', placement: 'landing' }),
        )
      ).status,
    ).toBe(422);

    const status = (s) => editor.c.post(`${A}/admin/banners/${d.id}/status`, { status: s });
    expect((await status('draft')).status).toBe(409);
    expect((await status('published')).body.state).toBe('live');
    expect((await editor.c.del(`${A}/admin/banners/${d.id}`)).status).toBe(409);
    expect((await status('draft')).body.state).toBe('draft');
    expect(await lastAudit('banner.unpublish', d.id)).toBeTruthy();
    expect((await editor.c.del(`${A}/admin/banners/${d.id}`)).status).toBe(204);
    expect(await lastAudit('banner.delete', d.id)).toBeTruthy();
    expect(fs.existsSync(path.join(MEDIA_DIR, second.key))).toBe(false);
    // The first image is still used by archived banners, so it stays.
    expect(fs.existsSync(path.join(MEDIA_DIR, image.key))).toBe(true);
    expect((await editor.c.get(`${A}/admin/banners/${d.id}`)).status).toBe(404);
    expect(
      (await editor.c.get(`${A}/admin/banners?state=archived`)).body.items.length,
    ).toBeGreaterThan(0);
  });
});
