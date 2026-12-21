import express from 'express';
import { z } from 'zod';
import { requireStaff, requirePermission } from '../middleware/auth.js';
import {
  listPromoCodes,
  createPromoCode,
  updatePromoCode,
  deletePromoCode,
  promoRedemptions,
  listCashbackRules,
  createCashbackRule,
  updateCashbackRule,
  deleteCashbackRule,
  referralProgram,
  updateReferralProgram,
} from '../admin/promotions.js';

const kobo = z.number().int().min(0).max(100_000_000_00);
const date = z.string().datetime({ offset: true }).nullable();
const scope = z.discriminatedUnion('type', [
  z.object({ type: z.literal('all') }),
  z.object({ type: z.literal('category'), id: z.number().int().positive() }),
  z.object({ type: z.literal('service'), id: z.number().int().positive() }),
]);

const promoFields = {
  description: z.string().trim().max(255).nullable(),
  valueType: z.enum(['percent', 'flat']),
  value: z.number().int().min(1).max(100_000_000_00), // basis points or kobo
  maxDiscount: kobo.nullable(),
  minAmount: kobo,
  scope,
  usageLimit: z.number().int().min(1).max(10_000_000).nullable(),
  perUserLimit: z.number().int().min(1).max(1000),
  firstPurchaseOnly: z.boolean(),
  startsAt: date,
  endsAt: date,
  isActive: z.boolean(),
};
const createPromo = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{3,30}$/, '3–30 letters, numbers or dashes'),
  ...promoFields,
  description: promoFields.description.default(null),
  maxDiscount: promoFields.maxDiscount.default(null),
  minAmount: kobo.default(0),
  scope: scope.default({ type: 'all' }),
  usageLimit: promoFields.usageLimit.default(null),
  perUserLimit: promoFields.perUserLimit.default(1),
  firstPurchaseOnly: z.boolean().default(false),
  startsAt: date.default(null),
  endsAt: date.default(null),
  isActive: z.boolean().default(true),
});
const updatePromo = z.object(promoFields).partial().strict();

const ruleFields = {
  name: z.string().trim().min(2).max(100),
  percentBp: z.number().int().min(1).max(5000), // up to 50%
  cap: kobo.nullable(),
  minAmount: kobo,
  scope,
  startsAt: date,
  endsAt: date,
  isActive: z.boolean(),
};
const createRule = z.object({
  ...ruleFields,
  cap: kobo.nullable().default(null),
  minAmount: kobo.default(0),
  scope: scope.default({ type: 'all' }),
  startsAt: date.default(null),
  endsAt: date.default(null),
  isActive: z.boolean().default(true),
});
const updateRule = z.object(ruleFields).partial().strict();

const referralSettings = z
  .object({
    enabled: z.boolean(),
    trigger: z.enum(['first_funding', 'first_purchase']),
    minAmount: kobo,
    referrerBonus: z.number().int().min(0).max(10_000_00), // ₦10,000 ceiling
    refereeBonus: z.number().int().min(0).max(10_000_00),
  })
  .partial()
  .strict();

const id = z.coerce.number().int().positive();
const page = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(5).max(100).default(25),
});

/** Admin › Promotions. Every change is audit-logged. */
export function adminPromotionsRouter({ db }) {
  const r = express.Router();
  r.use('/admin', requireStaff({ db }));
  const manage = requirePermission('promotions.manage');

  // Categories and services a promotion can target.
  r.get('/admin/promotions/scopes', manage, async (_req, res) => {
    const [cats, svcs] = await Promise.all([
      db('service_categories').orderBy('sort').select('id', 'name'),
      db('services').orderBy(['category_id', 'name']).select('id', 'name', 'category_id'),
    ]);
    res.json({
      categories: cats.map((c) => ({
        id: c.id,
        name: c.name,
        services: svcs
          .filter((s) => s.category_id === c.id)
          .map(({ id: sid, name }) => ({ id: sid, name })),
      })),
    });
  });

  r.get('/admin/promo-codes', manage, async (req, res) => {
    const q = z
      .object({
        q: z.string().trim().max(40).optional(),
        state: z.enum(['active', 'scheduled', 'expired', 'paused']).optional(),
      })
      .parse(req.query);
    res.set('Cache-Control', 'no-store').json(await listPromoCodes(db, q));
  });
  r.post('/admin/promo-codes', manage, async (req, res) => {
    res.status(201).json(await createPromoCode(db, req, createPromo.parse(req.body)));
  });
  r.patch('/admin/promo-codes/:id', manage, async (req, res) => {
    res.json(await updatePromoCode(db, req, id.parse(req.params.id), updatePromo.parse(req.body)));
  });
  r.delete('/admin/promo-codes/:id', manage, async (req, res) => {
    await deletePromoCode(db, req, id.parse(req.params.id));
    res.status(204).end();
  });
  r.get('/admin/promo-codes/:id/redemptions', manage, async (req, res) => {
    res.json(await promoRedemptions(db, id.parse(req.params.id), page.parse(req.query)));
  });

  r.get('/admin/cashback-rules', manage, async (_req, res) => {
    res.set('Cache-Control', 'no-store').json(await listCashbackRules(db));
  });
  r.post('/admin/cashback-rules', manage, async (req, res) => {
    res.status(201).json(await createCashbackRule(db, req, createRule.parse(req.body)));
  });
  r.patch('/admin/cashback-rules/:id', manage, async (req, res) => {
    res.json(
      await updateCashbackRule(db, req, id.parse(req.params.id), updateRule.parse(req.body)),
    );
  });
  r.delete('/admin/cashback-rules/:id', manage, async (req, res) => {
    await deleteCashbackRule(db, req, id.parse(req.params.id));
    res.status(204).end();
  });

  r.get('/admin/referrals', manage, async (_req, res) => {
    res.set('Cache-Control', 'no-store').json(await referralProgram(db));
  });
  r.put('/admin/referrals', manage, async (req, res) => {
    res.json(await updateReferralProgram(db, req, referralSettings.parse(req.body)));
  });

  return r;
}
