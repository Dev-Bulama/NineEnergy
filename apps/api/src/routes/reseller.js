import express from 'express';
import { z } from 'zod';
import { purchaseSchema, verifySchema } from '@nine/shared';
import { HttpError } from '../lib/errors.js';
import { publicCatalogue, serviceDetail } from '../catalogue/service.js';
import { createPurchase, verifyBeneficiary, requeryTransaction } from '../orders/purchase.js';
import { transactionQuery } from '../orders/serialize.js';
import { apiKeyAuth, requireScope, keyRateLimit } from '../reseller/keys.js';
import { apiTransaction } from '../reseller/serialize.js';

const reference = z
  .string()
  .trim()
  .regex(
    /^[A-Za-z0-9_.:-]{6,64}$/,
    'Use 6–64 letters, digits, dots, dashes, colons or underscores',
  );

const apiPurchaseSchema = purchaseSchema
  .omit({ pin: true, saveBeneficiary: true, nickname: true, promoCode: true })
  .extend({ reference })
  .strict();

/**
 * Reseller API, /api/v1/reseller/*. Authenticated with an X-API-Key header (no cookies, no
 * PIN: the key is the credential). Documented in docs/api/reseller.md and on /developers.
 */
export function resellerRouter({ db }) {
  const r = express.Router();
  r.use('/reseller', apiKeyAuth({ db }), keyRateLimit({ db }), (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  const read = requireScope('read');
  const buy = requireScope('purchase');

  const balance = async (userId) =>
    Number((await db('wallets').where({ user_id: userId }).first('balance'))?.balance || 0);

  r.get('/reseller/balance', read, async (req, res) => {
    res.json({ balance: await balance(req.user.id), currency: 'NGN', tier: req.user.tier });
  });

  r.get('/reseller/services', read, async (req, res) => {
    res.json({ categories: await publicCatalogue(db, req.user.tier) });
  });

  r.get('/reseller/services/:code', read, async (req, res) => {
    res.json({ service: await serviceDetail(db, req.params.code, req.user.tier) });
  });

  r.post('/reseller/verify', read, async (req, res) => {
    const info = await verifyBeneficiary(db, req.user, verifySchema.strict().parse(req.body));
    if (!info.ok && !info.skipped)
      throw new HttpError(422, 'VERIFY_FAILED', info.message, {
        fields: { beneficiary: info.message },
      });
    res.json({ verification: info });
  });

  const byReference = (userId, ref) =>
    transactionQuery(db)
      .where('t.user_id', userId)
      .where((w) => w.where('t.reference', ref).orWhere('t.client_reference', ref))
      .first();

  r.post('/reseller/purchases', buy, async (req, res) => {
    const input = apiPurchaseSchema.parse(req.body);
    // The same reference twice returns the first order instead of buying again.
    const prior = await byReference(req.user.id, input.reference);
    if (prior) return res.status(200).json({ duplicate: true, transaction: apiTransaction(prior) });
    const { reference: clientReference, ...order } = input;
    const t = await createPurchase(db, req.user, order, {
      idempotencyKey: `api:${clientReference}`,
      clientReference,
      channel: 'api',
      skipPin: true,
    });
    const full = await transactionQuery(db).where('t.id', t.id).first();
    res.status(201).json({
      duplicate: false,
      transaction: apiTransaction(full),
      balance: await balance(req.user.id),
    });
  });

  r.get('/reseller/purchases', read, async (req, res) => {
    const q = z
      .object({
        status: z.enum(['successful', 'processing', 'pending', 'failed', 'reversed']).optional(),
        from: z.coerce.date().optional(),
        to: z.coerce.date().optional(),
        page: z.coerce.number().int().min(1).max(10_000).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(50),
      })
      .strict()
      .parse(req.query);
    const base = transactionQuery(db).where('t.user_id', req.user.id);
    if (q.status === 'processing') base.whereIn('t.status', ['initiated', 'processing']);
    else if (q.status) base.where('t.status', q.status);
    if (q.from) base.where('t.created_at', '>=', q.from);
    if (q.to) base.where('t.created_at', '<', q.to);
    const [{ n }] = await base.clone().clearSelect().count({ n: '*' });
    const rows = await base
      .orderBy('t.id', 'desc')
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize);
    res.json({
      items: rows.map(apiTransaction),
      total: Number(n),
      page: q.page,
      pageSize: q.pageSize,
    });
  });

  r.get('/reseller/purchases/:reference', read, async (req, res) => {
    const ref = String(req.params.reference).slice(0, 64);
    let t = await byReference(req.user.id, ref);
    if (!t) throw new HttpError(404, 'NOT_FOUND', 'No purchase with that reference.');
    // Ask the provider again when it's still open, so polling clients see the latest state.
    if (['pending', 'processing'].includes(t.status) && req.query.refresh === 'true') {
      await requeryTransaction(db, t);
      t = await transactionQuery(db).where('t.id', t.id).first();
    }
    res.json({ transaction: apiTransaction(t) });
  });

  return r;
}
