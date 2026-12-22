import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env.js';
import { requireStaff, requirePermission } from '../middleware/auth.js';
import { audit } from '../auth/audit.js';
import { sendCsv } from '../lib/csv.js';
import { lagosDate } from '../admin/period.js';
import {
  placements,
  recordEvents,
  listBanners,
  getBanner,
  createBanner,
  updateBanner,
  setBannerStatus,
  deleteBanner,
  bannerAnalytics,
  analyticsRows,
} from '../content/banners.js';
import { saveBannerImage, imageUrls } from '../content/images.js';
import { TYPES, PLATFORMS } from '../content/targeting.js';

const platform = z.enum(PLATFORMS);
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #FFC300');
const isoOrNull = z
  .string()
  .datetime({ offset: true })
  .nullable()
  .optional()
  .or(z.literal('').transform(() => null));
const optText = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => v || null);

const banner = z
  .object({
    type: z.enum(TYPES),
    name: z.string().trim().min(2).max(100),
    placement: z.string().max(40),
    title: optText(120),
    body: optText(600),
    ctaText: optText(40),
    ctaLink: optText(255),
    image: optText(120),
    imageWidth: z.number().int().min(1).max(10000).nullable().optional(),
    imageHeight: z.number().int().min(1).max(20000).nullable().optional(),
    imageAlt: optText(160),
    platforms: z.array(platform).min(1, 'Pick at least one platform').max(3),
    audience: z.object({
      kind: z.enum(['all', 'new', 'tier', 'zero_txn', 'inactive', 'users']),
      days: z.number().int().min(1).max(365).optional(),
      tiers: z.array(z.number().int().min(1).max(3)).max(3).optional(),
      userIds: z.array(z.string().trim().max(190)).max(500).optional(),
    }),
    frequency: z.object({
      kind: z.enum(['always', 'session', 'daily', 'hours', 'once']),
      hours: z.number().int().min(1).max(720).optional(),
    }),
    style: z
      .object({
        speed: z.enum(['slow', 'normal', 'fast']).optional(),
        background: hex.optional(),
        color: hex.optional(),
        tone: z.enum(['info', 'warning', 'success']).optional(),
      })
      .strict()
      .nullable()
      .optional(),
    dismissible: z.boolean().default(true),
    allowNeverAgain: z.boolean().default(false),
    priority: z.number().int().min(-100).max(100).default(0),
    startsAt: isoOrNull,
    endsAt: isoOrNull,
    publish: z.boolean().optional(),
  })
  .strict();

/** Public feed and event tracking (web and mobile), plus Admin › Content. */
export function contentRouter({ db }) {
  const r = express.Router();

  r.get('/content/placements', async (req, res) => {
    const q = z.object({ platform: platform.default('web') }).parse(req.query);
    res.set('Cache-Control', req.user ? 'private, no-store' : 'public, max-age=60');
    if (req.user) res.set('Vary', 'Cookie, Authorization');
    res.json(await placements(db, { platform: q.platform, userId: req.user?.id || null }));
  });

  r.post(
    '/content/events',
    rateLimit({
      windowMs: 60_000,
      limit: env.isTest ? 10_000 : 120,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
    }),
    async (req, res) => {
      const body = z
        .object({
          platform,
          visitorId: z
            .string()
            .regex(/^[A-Za-z0-9_-]{8,40}$/)
            .optional(),
          events: z
            .array(
              z.object({
                bannerId: z.string().uuid(),
                type: z.enum(['impression', 'click', 'dismiss', 'never']),
              }),
            )
            .min(1)
            .max(20),
        })
        .parse(req.body);
      res.json(await recordEvents(db, { ...body, userId: req.user?.id || null }));
    },
  );

  // ── Admin › Content ──
  const staff = requireStaff({ db });
  const can = [staff, requirePermission('content.manage')];
  const noStore = (res) => res.set('Cache-Control', 'no-store');

  r.get('/admin/banners', ...can, async (req, res) => {
    const q = z
      .object({
        type: z.enum(TYPES).optional(),
        state: z.enum(['draft', 'scheduled', 'live', 'expired', 'archived']).optional(),
      })
      .parse(req.query);
    noStore(res).json(await listBanners(db, q));
  });
  r.post('/admin/banners/images', ...can, async (req, res) => {
    const body = z
      .object({
        contentBase64: z.string().min(1).max(11_000_000),
        fileName: z.string().max(200).optional(),
      })
      .parse(req.body);
    const img = await saveBannerImage(body.contentBase64);
    await audit(db, req, {
      action: 'banner.image_upload',
      entityType: 'banner_image',
      entityId: img.key,
      after: { fileName: body.fileName || null, width: img.width, height: img.height },
    });
    res.status(201).json({ image: { ...img, urls: imageUrls(img.key) } });
  });
  r.get('/admin/banners/analytics.csv', ...can, async (req, res) => {
    const today = lagosDate();
    const q = z.object({ from: ymd.default(today), to: ymd.default(today) }).parse(req.query);
    const rows = await analyticsRows(db, q);
    await audit(db, req, { action: 'banner.analytics_export', entityType: 'banner', after: q });
    sendCsv(
      res,
      `nine-banner-analytics-${q.from}-to-${q.to}.csv`,
      [
        'Banner',
        'Type',
        'Placement',
        'Platform',
        'Impressions',
        'Unique viewers',
        'Clicks',
        'CTR',
        'Dismissals',
      ],
      rows,
    );
  });
  r.post('/admin/banners', ...can, async (req, res) => {
    res.status(201).json(await createBanner(db, req, banner.parse(req.body)));
  });
  r.get('/admin/banners/:id', ...can, async (req, res) => {
    noStore(res).json(await getBanner(db, z.string().uuid().parse(req.params.id)));
  });
  r.put('/admin/banners/:id', ...can, async (req, res) => {
    const input = banner.omit({ publish: true }).parse(req.body);
    res.json(await updateBanner(db, req, z.string().uuid().parse(req.params.id), input));
  });
  r.post('/admin/banners/:id/status', ...can, async (req, res) => {
    const { status } = z
      .object({ status: z.enum(['published', 'draft', 'archived']) })
      .parse(req.body);
    res.json(await setBannerStatus(db, req, z.string().uuid().parse(req.params.id), status));
  });
  r.delete('/admin/banners/:id', ...can, async (req, res) => {
    await deleteBanner(db, req, z.string().uuid().parse(req.params.id));
    res.status(204).end();
  });
  r.get('/admin/banners/:id/analytics', ...can, async (req, res) => {
    const today = lagosDate();
    const q = z.object({ from: ymd.optional(), to: ymd.default(today) }).parse(req.query);
    const from =
      q.from || new Date(Date.parse(`${q.to}T00:00:00Z`) - 29 * 864e5).toISOString().slice(0, 10);
    noStore(res).json(
      await bannerAnalytics(db, z.string().uuid().parse(req.params.id), { from, to: q.to }),
    );
  });

  return r;
}
