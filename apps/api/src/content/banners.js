import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from '../lib/errors.js';
import { parseJson } from '../lib/json.js';
import { audit } from '../auth/audit.js';
import { bus } from '../notifications/index.js';
import { getSetting, setSetting } from '../services/settings.js';
import { MEDIA_DIR } from '../catalogue/importer.js';
import { lagosDay as lagosDaySql } from '../admin/period.js';
import { imageUrls, removeBannerImage } from './images.js';
import { PLACEMENTS, ctaTarget, eligible, liveState } from './targeting.js';

/**
 * The content engine: one feed (`placements`) for the web and the mobile apps, event
 * tracking for analytics and frequency caps, and the admin side. Every change bumps
 * `content.version` and is pushed to open apps over the notification stream (SSE).
 */

const bad = (field, message) =>
  new HttpError(422, 'VALIDATION_ERROR', message, { fields: { [field]: message } });

function fromRow(r) {
  return {
    id: r.public_id,
    type: r.type,
    name: r.name,
    placement: r.placement,
    title: r.title,
    body: r.body,
    ctaText: r.cta_text,
    ctaLink: r.cta_link,
    image: r.image,
    imageWidth: r.image_width,
    imageHeight: r.image_height,
    imageAlt: r.image_alt,
    platforms: parseJson(r.platforms, []),
    audience: parseJson(r.audience, { kind: 'all' }),
    frequency: parseJson(r.frequency, { kind: 'always' }),
    style: parseJson(r.style, null),
    dismissible: Boolean(r.dismissible),
    allowNeverAgain: Boolean(r.allow_never_again),
    priority: r.priority,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    status: r.status,
  };
}

/** What apps receive: no staff-only fields, audience or internal ids. */
function toPublic(b) {
  const cta = b.ctaLink ? ctaTarget(b.ctaLink) : null;
  return {
    id: b.id,
    type: b.type,
    placement: b.placement,
    title: b.title,
    body: b.body,
    cta: cta && b.ctaText ? { text: b.ctaText, link: b.ctaLink, ...cta } : null,
    image: b.image
      ? { ...imageUrls(b.image), width: b.imageWidth, height: b.imageHeight, alt: b.imageAlt || '' }
      : null,
    style: b.style,
    dismissible: b.dismissible,
    allowNeverAgain: b.allowNeverAgain,
    frequency: b.frequency,
    priority: b.priority,
  };
}

async function viewerContext(db, userId) {
  const u = await db('users').where({ id: userId }).first('public_id', 'created_at', 'kyc_tier');
  if (!u) return null;
  const [t] = await db('transactions')
    .where({ user_id: userId, status: 'successful' })
    .select(db.raw('COUNT(*) AS n'), db.raw('MAX(created_at) AS last_at'));
  return {
    id: u.public_id,
    createdAt: u.created_at,
    kycTier: u.kyc_tier,
    purchases: Number(t?.n || 0),
    lastPurchaseAt: t?.last_at || null,
  };
}

async function historyFor(db, userId, bannerIds) {
  if (!userId || !bannerIds.length) return {};
  const rows = await db('banner_events')
    .where({ user_id: userId })
    .whereIn('banner_id', bannerIds)
    .groupBy('banner_id')
    .select(
      'banner_id',
      db.raw("MAX(CASE WHEN type = 'impression' THEN created_at END) AS last_at"),
      db.raw("SUM(type = 'impression') AS impressions"),
      db.raw("SUM(type = 'never') AS never"),
      db.raw("SUM(type = 'dismiss') AS dismissed"),
    );
  return Object.fromEntries(
    rows.map((r) => [
      r.banner_id,
      {
        lastImpressionAt: r.last_at,
        impressions: Number(r.impressions),
        never: Number(r.never) > 0,
        dismissed: Number(r.dismissed) > 0,
      },
    ]),
  );
}

/**
 * GET /content/placements: every banner this viewer should see now, grouped by type and
 * placement, highest priority first. `userId` is null for visitors who aren't signed in.
 */
export async function placements(db, { platform, userId = null, now = new Date() }) {
  const rows = await db('banners')
    .where({ status: 'published' })
    .where((w) => w.whereNull('starts_at').orWhere('starts_at', '<=', now))
    .where((w) => w.whereNull('ends_at').orWhere('ends_at', '>', now))
    .orderBy([
      { column: 'priority', order: 'desc' },
      { column: 'id', order: 'desc' },
    ]);
  const user = userId ? await viewerContext(db, userId) : null;
  const history = await historyFor(
    db,
    user && userId,
    rows.map((r) => r.id),
  );
  const out = {
    version: Number(await getSetting(db, 'content.version')) || 1,
    popups: [],
    hero: {},
    inline: {},
    marquee: [],
    announcements: [],
  };
  for (const r of rows) {
    const b = fromRow(r);
    const h = history[r.id] || {};
    // A dismissed announcement stays away for this account.
    const hist = b.type === 'announcement' && h.dismissed ? { ...h, never: true } : h;
    if (!eligible(b, { platform, user, history: hist, now })) continue;
    const p = toPublic(b);
    if (b.type === 'popup') out.popups.push(p);
    else if (b.type === 'hero') (out.hero[b.placement] ||= []).push(p);
    else if (b.type === 'inline') (out.inline[b.placement] ||= []).push(p);
    else if (b.type === 'marquee') out.marquee.push(p);
    else out.announcements.push(p);
  }
  return out;
}

/** POST /content/events: impressions, clicks and dismissals (up to 20 at once). */
export async function recordEvents(db, { userId, visitorId, platform, events }) {
  const ids = [...new Set(events.map((e) => e.bannerId))];
  const rows = await db('banners').whereIn('public_id', ids).select('id', 'public_id', 'type');
  const byId = Object.fromEntries(rows.map((r) => [r.public_id, r]));
  const now = new Date();
  const insert = [];
  for (const e of events) {
    const b = byId[e.bannerId];
    if (!b) continue;
    // "Don't show again" needs an account to remember it by.
    if (e.type === 'never' && !userId) continue;
    insert.push({
      banner_id: b.id,
      user_id: userId || null,
      visitor_id: userId ? null : visitorId || null,
      platform,
      type: e.type,
      created_at: now,
    });
  }
  if (insert.length) await db('banner_events').insert(insert);
  return { recorded: insert.length };
}

// ── Admin ──

/** Bump content.version and tell open apps to refetch. */
export async function contentChanged(db) {
  const version = (Number(await getSetting(db, 'content.version')) || 1) + 1;
  await setSetting(db, 'content.version', version);
  bus.emit('content', { version });
  return version;
}

async function stats(db, bannerIds) {
  if (!bannerIds.length) return {};
  const rows = await db('banner_events')
    .whereIn('banner_id', bannerIds)
    .groupBy('banner_id')
    .select(
      'banner_id',
      db.raw("SUM(type = 'impression') AS impressions"),
      db.raw("SUM(type = 'click') AS clicks"),
    );
  return Object.fromEntries(
    rows.map((r) => [
      r.banner_id,
      { impressions: Number(r.impressions), clicks: Number(r.clicks) },
    ]),
  );
}

function adminView(r, s) {
  const b = fromRow(r);
  const impressions = s?.impressions || 0;
  const clicks = s?.clicks || 0;
  return {
    ...b,
    state: liveState(b),
    preview: toPublic(b),
    stats: {
      impressions,
      clicks,
      ctr: impressions ? Math.round((clicks / impressions) * 1000) / 10 : 0,
    },
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function listBanners(db, { type, state } = {}) {
  const q = db('banners').orderBy([
    { column: 'status', order: 'asc' },
    { column: 'priority', order: 'desc' },
    { column: 'id', order: 'desc' },
  ]);
  if (type) q.where({ type });
  if (state === 'archived') q.where({ status: 'archived' });
  else q.whereNot({ status: 'archived' });
  const rows = await q;
  const s = await stats(
    db,
    rows.map((r) => r.id),
  );
  let items = rows.map((r) => adminView(r, s[r.id]));
  if (state && state !== 'archived') items = items.filter((b) => b.state === state);
  return { items, placements: PLACEMENTS };
}

async function findRow(db, publicId) {
  const r = await db('banners').where({ public_id: publicId }).first();
  if (!r) throw new HttpError(404, 'NOT_FOUND', 'Banner not found.');
  return r;
}

export async function getBanner(db, publicId) {
  const r = await findRow(db, publicId);
  const s = await stats(db, [r.id]);
  return adminView(r, s[r.id]);
}

/** Check the type rules and turn emails into account ids. Returns the row to store. */
async function toRow(db, input) {
  const { type } = input;
  if (!PLACEMENTS[type]?.[input.placement]) throw bad('placement', 'Pick where this shows.');
  if ((type === 'hero' || type === 'popup') && !input.image && !(type === 'popup' && input.title))
    throw bad('image', type === 'hero' ? 'Add an image.' : 'Add an image or a title.');
  if (type === 'inline' && !input.image && !input.title)
    throw bad('image', 'Add an image or a title.');
  if ((type === 'marquee' || type === 'announcement') && !input.body)
    throw bad('body', 'Add the text to show.');
  if (Boolean(input.ctaText) !== Boolean(input.ctaLink))
    throw bad(input.ctaText ? 'ctaLink' : 'ctaText', 'A button needs both text and a link.');
  if (input.ctaLink && !ctaTarget(input.ctaLink))
    throw bad(
      'ctaLink',
      'Use an app route (/app/…), a service (service:airtime or service:data/mtn-data) or an https:// link.',
    );
  if (input.image) {
    if (!/^banners\/[0-9a-f-]{36}$/.test(input.image))
      throw bad('image', 'Upload the image again.');
    const ok = await fs
      .stat(path.join(MEDIA_DIR, input.image, '1600.webp'))
      .then(() => true)
      .catch(() => false);
    if (!ok) throw bad('image', 'Upload the image again.');
  }
  if (input.startsAt && input.endsAt && new Date(input.endsAt) <= new Date(input.startsAt))
    throw bad('endsAt', 'The end must be after the start.');

  let audience = input.audience;
  if (audience.kind === 'users') {
    const refs = [...new Set(audience.userIds || [])];
    if (!refs.length) throw bad('audience', 'Add at least one customer.');
    const emails = refs.filter((x) => x.includes('@')).map((x) => x.toLowerCase());
    const ids = refs.filter((x) => !x.includes('@'));
    const found = await db('users')
      .where((w) =>
        w
          .whereIn('email', emails.length ? emails : [''])
          .orWhereIn('public_id', ids.length ? ids : ['']),
      )
      .select('public_id', 'email');
    const known = new Set(found.flatMap((u) => [u.public_id, u.email.toLowerCase()]));
    const missing = refs.filter((x) => !known.has(x.includes('@') ? x.toLowerCase() : x));
    if (missing.length)
      throw bad(
        'audience',
        `No account for: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? '…' : ''}`,
      );
    audience = { kind: 'users', userIds: found.map((u) => u.public_id) };
  } else if (audience.kind === 'tier' && !(audience.tiers || []).length) {
    throw bad('audience', 'Pick at least one tier.');
  }

  return {
    type,
    name: input.name,
    placement: input.placement,
    title: input.title || null,
    body: input.body || null,
    cta_text: input.ctaText || null,
    cta_link: input.ctaLink || null,
    image: input.image || null,
    image_width: input.image ? input.imageWidth || null : null,
    image_height: input.image ? input.imageHeight || null : null,
    image_alt: input.imageAlt || null,
    platforms: JSON.stringify(input.platforms),
    audience: JSON.stringify(audience),
    frequency: JSON.stringify(input.frequency),
    style: input.style ? JSON.stringify(input.style) : null,
    dismissible: input.dismissible,
    allow_never_again: input.allowNeverAgain,
    priority: input.priority,
    starts_at: input.startsAt ? new Date(input.startsAt) : null,
    ends_at: input.endsAt ? new Date(input.endsAt) : null,
  };
}

/** Audit-friendly copy of a row (no timestamps). */
const snapshot = (r) => {
  const b = fromRow(r);
  delete b.id;
  return b;
};

export async function createBanner(db, req, input) {
  const row = await toRow(db, input);
  const publicId = crypto.randomUUID();
  const status = input.publish ? 'published' : 'draft';
  const [id] = await db('banners').insert({
    ...row,
    public_id: publicId,
    status,
    created_by: req.user.id,
    updated_by: req.user.id,
  });
  const created = await db('banners').where({ id }).first();
  await audit(db, req, {
    action: 'banner.create',
    entityType: 'banner',
    entityId: publicId,
    after: snapshot(created),
  });
  if (status === 'published') await contentChanged(db);
  return getBanner(db, publicId);
}

export async function updateBanner(db, req, publicId, input) {
  const before = await findRow(db, publicId);
  if (before.status === 'archived') throw new HttpError(409, 'ARCHIVED', 'Restore it first.');
  if (input.type !== before.type) throw bad('type', 'The type can’t change. Create a new one.');
  const row = await toRow(db, input);
  await db('banners')
    .where({ id: before.id })
    .update({ ...row, updated_by: req.user.id });
  const after = await db('banners').where({ id: before.id }).first();
  if (before.image && before.image !== after.image) await removeIfUnused(db, before.image);
  await audit(db, req, {
    action: 'banner.update',
    entityType: 'banner',
    entityId: publicId,
    before: snapshot(before),
    after: snapshot(after),
  });
  if (before.status === 'published') await contentChanged(db);
  return getBanner(db, publicId);
}

const STATUS_ACTION = {
  published: 'banner.publish',
  draft: 'banner.unpublish',
  archived: 'banner.archive',
};

export async function setBannerStatus(db, req, publicId, status) {
  const before = await findRow(db, publicId);
  if (before.status === status)
    throw new HttpError(
      409,
      'NO_CHANGE',
      `This is already ${status === 'published' ? 'live' : status}.`,
    );
  await db('banners').where({ id: before.id }).update({ status, updated_by: req.user.id });
  await audit(db, req, {
    action: STATUS_ACTION[status],
    entityType: 'banner',
    entityId: publicId,
    before: { status: before.status },
    after: { status },
  });
  if (before.status === 'published' || status === 'published') await contentChanged(db);
  return getBanner(db, publicId);
}

/** Only banners that never went out can be deleted; others are archived to keep analytics. */
export async function deleteBanner(db, req, publicId) {
  const before = await findRow(db, publicId);
  const [{ n }] = await db('banner_events').where({ banner_id: before.id }).count({ n: '*' });
  if (before.status === 'published' || Number(n) > 0)
    throw new HttpError(409, 'IN_USE', 'This has been shown to people. Archive it instead.');
  await db('banners').where({ id: before.id }).del();
  if (before.image) await removeIfUnused(db, before.image);
  await audit(db, req, {
    action: 'banner.delete',
    entityType: 'banner',
    entityId: publicId,
    before: snapshot(before),
  });
}

async function removeIfUnused(db, key) {
  const used = await db('banners').where({ image: key }).first('id');
  if (!used) await removeBannerImage(key);
}

/** Impressions, unique viewers, clicks and CTR per platform and per Lagos day. */
export async function bannerAnalytics(db, publicId, { from, to }) {
  const r = await findRow(db, publicId);
  const range = (q) =>
    q
      .where('banner_id', r.id)
      .where('created_at', '>=', new Date(`${from}T00:00:00+01:00`))
      .where('created_at', '<', new Date(new Date(`${to}T00:00:00+01:00`).getTime() + 864e5));
  const viewer = "COALESCE(CONCAT('u', user_id), CONCAT('v', visitor_id))";
  const byPlatform = await range(db('banner_events'))
    .groupBy('platform')
    .select(
      'platform',
      db.raw("SUM(type = 'impression') AS impressions"),
      db.raw(`COUNT(DISTINCT CASE WHEN type = 'impression' THEN ${viewer} END) AS viewers`),
      db.raw("SUM(type = 'click') AS clicks"),
      db.raw("SUM(type IN ('dismiss','never')) AS dismissals"),
    );
  const daily = await range(db('banner_events'))
    .groupBy('day')
    .orderBy('day')
    .select(
      db.raw(`DATE_FORMAT(${lagosDaySql('created_at')}, '%Y-%m-%d') AS day`),
      db.raw("SUM(type = 'impression') AS impressions"),
      db.raw("SUM(type = 'click') AS clicks"),
    );
  const [all] = await range(db('banner_events')).select(
    db.raw(`COUNT(DISTINCT CASE WHEN type = 'impression' THEN ${viewer} END) AS viewers`),
  );
  const row = (x) => {
    const impressions = Number(x.impressions || 0);
    const clicks = Number(x.clicks || 0);
    return {
      impressions,
      viewers: Number(x.viewers || 0),
      clicks,
      dismissals: Number(x.dismissals || 0),
      ctr: impressions ? Math.round((clicks / impressions) * 1000) / 10 : 0,
    };
  };
  const platforms = Object.fromEntries(
    ['web', 'ios', 'android'].map((p) => [p, row(byPlatform.find((x) => x.platform === p) || {})]),
  );
  const sum = (k) => Object.values(platforms).reduce((a, p) => a + p[k], 0);
  const impressions = sum('impressions');
  const clicks = sum('clicks');
  return {
    period: { from, to },
    totals: {
      impressions,
      viewers: Number(all?.viewers || 0),
      clicks,
      dismissals: sum('dismissals'),
      ctr: impressions ? Math.round((clicks / impressions) * 1000) / 10 : 0,
    },
    platforms,
    daily: daily.map((d) => ({
      day: d.day,
      impressions: Number(d.impressions),
      clicks: Number(d.clicks),
    })),
  };
}

/** One row per banner and platform for the period (CSV export). */
export async function analyticsRows(db, { from, to }) {
  const rows = await db('banner_events as e')
    .join('banners as b', 'b.id', 'e.banner_id')
    .where('e.created_at', '>=', new Date(`${from}T00:00:00+01:00`))
    .where('e.created_at', '<', new Date(new Date(`${to}T00:00:00+01:00`).getTime() + 864e5))
    .groupBy('b.id', 'b.name', 'b.type', 'b.placement', 'e.platform')
    .orderBy('b.id')
    .select(
      'b.name',
      'b.type',
      'b.placement',
      'e.platform',
      db.raw("SUM(e.type = 'impression') AS impressions"),
      db.raw(
        "COUNT(DISTINCT CASE WHEN e.type = 'impression' THEN COALESCE(CONCAT('u', e.user_id), CONCAT('v', e.visitor_id)) END) AS viewers",
      ),
      db.raw("SUM(e.type = 'click') AS clicks"),
      db.raw("SUM(e.type IN ('dismiss','never')) AS dismissals"),
    );
  return rows.map((r) => {
    const imp = Number(r.impressions);
    const clicks = Number(r.clicks);
    return [
      r.name,
      r.type,
      r.placement,
      r.platform,
      imp,
      Number(r.viewers),
      clicks,
      imp ? `${((clicks / imp) * 100).toFixed(1)}%` : '0.0%',
      Number(r.dismissals),
    ];
  });
}
