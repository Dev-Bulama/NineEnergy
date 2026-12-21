import express from 'express';
import { z } from 'zod';
import { purchaseSchema, quoteSchema, verifySchema } from '@nine/shared';
import { HttpError } from '../lib/errors.js';
import { requireAuth, requireVerified } from '../middleware/auth.js';
import { publicCatalogue, serviceDetail } from '../catalogue/service.js';
import {
  buildOrder,
  createPurchase,
  verifyBeneficiary,
  requeryTransaction,
} from '../orders/purchase.js';
import { serializeTransaction, transactionQuery } from '../orders/serialize.js';
import { receiptPdf } from '../orders/receipt.js';
import { makeLimiter } from './limits.js';

const channelOf = (req) =>
  req.get('x-client') === 'mobile' ? (req.get('x-platform') === 'ios' ? 'ios' : 'android') : 'web';

/** Catalogue (public), and purchases/transactions/beneficiaries (signed-in, verified). */
export function purchasesRouter({ db, limits }) {
  const r = express.Router();

  r.get('/catalogue', async (req, res) => {
    res
      .set('Cache-Control', 'private, max-age=30')
      .json({ categories: await publicCatalogue(db, req.user?.tier) });
  });
  r.get('/catalogue/:code', async (req, res) => {
    res.json({ service: await serviceDetail(db, req.params.code, req.user?.tier) });
  });

  const auth = [requireAuth, requireVerified({ db })];

  r.post('/purchases/verify', ...auth, makeLimiter('verify', limits), async (req, res) => {
    const info = await verifyBeneficiary(db, req.user, verifySchema.parse(req.body));
    if (!info.ok && !info.skipped)
      throw new HttpError(422, 'VERIFY_FAILED', info.message, {
        fields: { beneficiary: info.message },
      });
    res.json({ verification: info });
  });

  r.post('/purchases/quote', ...auth, async (req, res) => {
    const input = quoteSchema.parse(req.body);
    const order = await buildOrder(db, req.user, input, {
      // Renewal prices come from the smartcard lookup.
      verify: input.subscriptionType === 'renew' && Boolean(input.beneficiary),
      quoteOnly: true,
    });
    const wallet = await db('wallets').where({ user_id: req.user.id }).first('balance');
    res.json({ quote: order.quote, balance: Number(wallet?.balance || 0) });
  });

  r.post('/purchases', ...auth, makeLimiter('purchase', limits), async (req, res) => {
    const input = purchaseSchema.parse(req.body);
    const key = req.get('idempotency-key');
    if (key && !/^[A-Za-z0-9_-]{8,80}$/.test(key))
      throw new HttpError(400, 'BAD_IDEMPOTENCY_KEY', 'Invalid Idempotency-Key header.');
    const t = await createPurchase(db, req.user, input, {
      idempotencyKey: key || null,
      channel: channelOf(req),
    });
    const full = await transactionQuery(db).where('t.id', t.id).first();
    const wallet = await db('wallets').where({ user_id: req.user.id }).first('balance');
    res.status(201).json({
      transaction: serializeTransaction(full, { withSecrets: true }),
      balance: Number(wallet.balance),
    });
  });

  r.get('/transactions', ...auth, async (req, res) => {
    const q = z
      .object({
        status: z.enum(['successful', 'pending', 'failed', 'reversed']).optional(),
        category: z.string().max(60).optional(),
        search: z.string().trim().max(60).optional(),
        page: z.coerce.number().int().min(1).max(10_000).default(1),
        pageSize: z.coerce.number().int().min(1).max(50).default(20),
      })
      .parse(req.query);
    const base = transactionQuery(db).where('t.user_id', req.user.id);
    if (q.status === 'pending') base.whereIn('t.status', ['pending', 'processing', 'initiated']);
    else if (q.status) base.where('t.status', q.status);
    if (q.category) base.where('c.slug', q.category);
    if (q.search)
      base.where((w) =>
        w
          .where('t.beneficiary', 'like', `%${q.search}%`)
          .orWhere('t.reference', 'like', `%${q.search}%`),
      );
    const [{ n }] = await base.clone().clearSelect().count({ n: '*' });
    const rows = await base
      .orderBy('t.id', 'desc')
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize);
    res.set('Cache-Control', 'no-store').json({
      items: rows.map((t) => serializeTransaction(t)),
      total: Number(n),
      page: q.page,
      pageSize: q.pageSize,
    });
  });

  const own = async (req) => {
    const t = await transactionQuery(db)
      .where({ 't.reference': String(req.params.reference).slice(0, 40), 't.user_id': req.user.id })
      .first();
    if (!t) throw new HttpError(404, 'NOT_FOUND', 'Transaction not found.');
    return t;
  };

  r.get('/transactions/:reference', ...auth, async (req, res) => {
    const t = await own(req);
    const events = await db('transaction_events').where({ transaction_id: t.id }).orderBy('id');
    res
      .set('Cache-Control', 'no-store')
      .json({ transaction: serializeTransaction(t, { withSecrets: true, events }) });
  });

  r.post(
    '/transactions/:reference/requery',
    ...auth,
    makeLimiter('verify', limits),
    async (req, res) => {
      const t = await own(req);
      if (['pending', 'processing'].includes(t.status)) await requeryTransaction(db, t);
      const fresh = await transactionQuery(db).where('t.id', t.id).first();
      res.json({ transaction: serializeTransaction(fresh, { withSecrets: true }) });
    },
  );

  r.get('/transactions/:reference/receipt', ...auth, async (req, res) => {
    const t = await own(req);
    const pdf = await receiptPdf(serializeTransaction(t, { withSecrets: true }));
    res
      .set('Cache-Control', 'no-store')
      .attachment(`receipt-${t.reference}.pdf`)
      .type('application/pdf')
      .send(pdf);
  });

  r.get('/beneficiaries', ...auth, async (req, res) => {
    const q = db('beneficiaries as b')
      .join('services as s', 's.id', 'b.service_id')
      .join('service_categories as c', 'c.id', 's.category_id')
      .where('b.user_id', req.user.id)
      .orderBy('b.last_used_at', 'desc')
      .limit(100);
    if (req.query.service) q.where('s.code', String(req.query.service).slice(0, 80));
    const rows = await q.select(
      'b.id',
      'b.beneficiary',
      'b.nickname',
      'b.meta',
      'b.last_used_at',
      's.code as service',
      'c.slug as category',
      's.short_name',
      's.name',
    );
    res.json({
      items: rows.map((b) => ({
        id: b.id,
        beneficiary: b.beneficiary,
        nickname: b.nickname,
        service: b.service,
        category: b.category,
        serviceName: b.short_name || b.name,
        variation: JSON.parse(b.meta || '{}').variation || null,
        lastUsedAt: b.last_used_at,
      })),
    });
  });

  r.delete('/beneficiaries/:id', ...auth, async (req, res) => {
    const n = await db('beneficiaries')
      .where({ id: Number(req.params.id) || 0, user_id: req.user.id })
      .del();
    if (!n) throw new HttpError(404, 'NOT_FOUND', 'Not found.');
    res.status(204).end();
  });

  return r;
}
