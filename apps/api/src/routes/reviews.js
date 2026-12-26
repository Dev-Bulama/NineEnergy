import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { HttpError } from '../lib/errors.js';
import {
  requireAuth,
  requireVerified,
  requireStaff,
  requirePermission,
} from '../middleware/auth.js';
import { audit } from '../auth/audit.js';
import { notifyStaff } from '../admin/workQueue.js';

/**
 * Customer reviews. Customers who have bought something write one review (and can edit it,
 * which sends it back for checking). Staff with content.manage publish, hide, feature and
 * reply. The website shows published reviews with first name + last initial only.
 */
const reviewInput = z
  .object({
    rating: z.number().int().min(1, 'Pick a rating').max(5),
    title: z.string().trim().max(120).optional().or(z.literal('')),
    body: z
      .string()
      .trim()
      .min(10, 'Tell us a little more (at least 10 characters)')
      .max(1000, 'Keep it under 1,000 characters'),
  })
  .strict();

const publicName = (u) => `${u.first_name} ${String(u.last_name || '').charAt(0)}.`.trim();

const publicReview = (r) => ({
  id: r.public_id,
  rating: r.rating,
  title: r.title || null,
  body: r.body,
  name: publicName(r),
  reply: r.reply || null,
  featured: Boolean(r.featured),
  date: r.created_at,
});

const ownReview = (r) =>
  r && {
    id: r.public_id,
    rating: r.rating,
    title: r.title || '',
    body: r.body,
    status: r.status,
    reply: r.reply || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };

async function summary(db) {
  const [row] = await db('reviews')
    .where({ status: 'published' })
    .select(db.raw('COUNT(*) as n'), db.raw('AVG(rating) as avg'));
  const counts = await db('reviews')
    .where({ status: 'published' })
    .groupBy('rating')
    .select('rating')
    .count({ n: '*' });
  return {
    count: Number(row.n),
    average: row.n ? Math.round(Number(row.avg) * 10) / 10 : null,
    byRating: Object.fromEntries(
      [5, 4, 3, 2, 1].map((s) => [s, Number(counts.find((c) => c.rating === s)?.n || 0)]),
    ),
  };
}

export function reviewsRouter({ db }) {
  const r = express.Router();

  // ── Website ──
  r.get('/reviews', async (req, res) => {
    const q = z
      .object({
        page: z.coerce.number().int().min(1).max(500).default(1),
        featured: z.enum(['1']).optional(),
      })
      .parse(req.query);
    const pageSize = q.featured ? 6 : 12;
    const base = db('reviews as r')
      .join('users as u', 'u.id', 'r.user_id')
      .where('r.status', 'published')
      .whereNot('u.status', 'deleted');
    const rows = await base
      .clone()
      .orderBy([
        { column: 'r.featured', order: 'desc' },
        { column: 'r.created_at', order: 'desc' },
      ])
      .limit(pageSize)
      .offset((q.page - 1) * pageSize)
      .select('r.*', 'u.first_name', 'u.last_name');
    res.set('Cache-Control', 'public, max-age=60').json({
      ...(await summary(db)),
      page: q.page,
      pageSize,
      items: rows.map(publicReview),
    });
  });

  // ── Customer ──
  const me = [requireAuth, requireVerified({ db })];
  const eligible = async (userId) =>
    Boolean(await db('transactions').where({ user_id: userId, status: 'successful' }).first('id'));

  r.get('/me/review', ...me, async (req, res) => {
    const row = await db('reviews').where({ user_id: req.user.id }).first();
    res.set('Cache-Control', 'no-store').json({
      review: ownReview(row) || null,
      canReview: Boolean(row) || (await eligible(req.user.id)),
    });
  });

  r.put('/me/review', ...me, async (req, res) => {
    const input = reviewInput.parse(req.body);
    const existing = await db('reviews').where({ user_id: req.user.id }).first();
    if (!existing && !(await eligible(req.user.id)))
      throw new HttpError(
        403,
        'REVIEW_NOT_ELIGIBLE',
        'You can leave a review after your first successful purchase.',
      );
    const values = {
      rating: input.rating,
      title: input.title || null,
      body: input.body,
      // Any change is checked again before it shows on the website.
      status: 'pending',
      featured: false,
      updated_at: db.fn.now(),
    };
    if (existing) await db('reviews').where({ id: existing.id }).update(values);
    else
      await db('reviews').insert({
        ...values,
        public_id: crypto.randomUUID(),
        user_id: req.user.id,
      });
    const row = await db('reviews').where({ user_id: req.user.id }).first();
    notifyStaff(db, 'content.manage', {
      type: 'staff.review_pending',
      title: existing ? 'A review was edited' : 'New customer review',
      body: `${input.rating}★ from ${req.user.first_name}: waiting for approval.`,
      link: '/admin/content/reviews',
    });
    res.status(existing ? 200 : 201).json({ review: ownReview(row) });
  });

  r.delete('/me/review', ...me, async (req, res) => {
    const n = await db('reviews').where({ user_id: req.user.id }).del();
    if (!n) throw new HttpError(404, 'NOT_FOUND', 'You haven’t written a review.');
    res.status(204).end();
  });

  // ── Admin › Content › Reviews ──
  const can = [requireStaff({ db }), requirePermission('content.manage')];
  const findAdmin = async (publicId) => {
    const row = await db('reviews')
      .where({ public_id: String(publicId).slice(0, 36) })
      .first();
    if (!row) throw new HttpError(404, 'NOT_FOUND', 'Review not found.');
    return row;
  };
  const adminView = (x) => ({
    ...publicReview(x),
    status: x.status,
    customer: {
      id: x.user_public_id,
      name: `${x.first_name} ${x.last_name}`,
      customerId: x.customer_id,
    },
    moderatedBy: x.mod_first ? `${x.mod_first} ${x.mod_last}` : null,
    moderatedAt: x.moderated_at,
    updatedAt: x.updated_at,
  });
  const adminQuery = () =>
    db('reviews as r')
      .join('users as u', 'u.id', 'r.user_id')
      .leftJoin('users as m', 'm.id', 'r.moderated_by')
      .select(
        'r.*',
        'u.first_name',
        'u.last_name',
        'u.customer_id',
        'u.public_id as user_public_id',
        'm.first_name as mod_first',
        'm.last_name as mod_last',
      );

  r.get('/admin/reviews', ...can, async (req, res) => {
    const q = z
      .object({
        status: z.enum(['pending', 'published', 'hidden', 'all']).default('pending'),
        page: z.coerce.number().int().min(1).max(1000).default(1),
      })
      .parse(req.query);
    const pageSize = 20;
    const base = adminQuery();
    if (q.status !== 'all') base.where('r.status', q.status);
    const [counts, rows] = await Promise.all([
      db('reviews').groupBy('status').select('status').count({ n: '*' }),
      base
        .orderBy('r.updated_at', 'desc')
        .limit(pageSize)
        .offset((q.page - 1) * pageSize),
    ]);
    const total = (s) => Number(counts.find((c) => c.status === s)?.n || 0);
    res.set('Cache-Control', 'no-store').json({
      counts: { pending: total('pending'), published: total('published'), hidden: total('hidden') },
      summary: await summary(db),
      page: q.page,
      pageSize,
      items: rows.map(adminView),
    });
  });

  r.patch('/admin/reviews/:id', ...can, async (req, res) => {
    const body = z
      .object({
        status: z.enum(['published', 'hidden']).optional(),
        featured: z.boolean().optional(),
        reply: z.string().trim().max(1000).nullable().optional(),
      })
      .strict()
      .refine((b) => Object.keys(b).length, 'Nothing to change')
      .parse(req.body);
    const before = await findAdmin(req.params.id);
    const update = { moderated_by: req.user.id, moderated_at: db.fn.now() };
    if (body.status) update.status = body.status;
    if (body.featured !== undefined) {
      if (body.featured && (body.status || before.status) !== 'published')
        throw new HttpError(409, 'NOT_PUBLISHED', 'Publish the review before featuring it.');
      update.featured = body.featured;
    }
    if (body.status === 'hidden') update.featured = false;
    if (body.reply !== undefined) update.reply = body.reply || null;
    await db('reviews').where({ id: before.id }).update(update);
    const after = await db('reviews').where({ id: before.id }).first();
    await audit(db, req, {
      action: 'review.moderate',
      entityType: 'review',
      entityId: before.public_id,
      before: { status: before.status, featured: Boolean(before.featured), reply: before.reply },
      after: { status: after.status, featured: Boolean(after.featured), reply: after.reply },
    });
    const row = await adminQuery().where('r.id', before.id).first();
    res.json(adminView(row));
  });

  return r;
}
