import express from 'express';
import { z } from 'zod';
import { HttpError } from '../lib/errors.js';
import { requireAuth, requireVerified } from '../middleware/auth.js';
import { getSetting } from '../services/settings.js';
import { ensureWallet } from '../wallet/ledger.js';
import { quote, initFunding, verifyFunding, getOrCreateVirtualAccount } from '../wallet/funding.js';
import { walletHistory, statementData, statementCsv, statementPdf } from '../wallet/history.js';
import { makeLimiter } from './limits.js';

const amountSchema = z.coerce.number().int('Amount must be in kobo').positive();
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const lagosStart = (d) => new Date(`${d}T00:00:00+01:00`); // Africa/Lagos is UTC+1, no DST

const serializeFunding = (f) => ({
  reference: f.reference,
  channel: f.channel,
  amount: Number(f.amount),
  fee: Number(f.fee),
  gross: Number(f.gross),
  status: f.status,
  authorizationUrl: f.status === 'pending' ? f.authorization_url : null,
  paymentMethod: f.payment_method,
  failureReason: f.status === 'review' ? 'Under review by our team' : f.failure_reason,
  createdAt: f.created_at,
  paidAt: f.paid_at,
});

const serializeVa = (va) =>
  va && { accountNumber: va.account_number, accountName: va.account_name, bankName: va.bank_name };

export function walletRouter({ db, limits }) {
  const r = express.Router();
  r.use('/wallet', requireAuth, requireVerified({ db }));

  const ownFunding = async (req) => {
    const f = await db('wallet_fundings')
      .where({ reference: String(req.params.reference).slice(0, 64), user_id: req.user.id })
      .first();
    if (!f) throw new HttpError(404, 'NOT_FOUND', 'Funding not found.');
    return f;
  };

  r.get('/wallet', async (req, res) => {
    const wallet = await ensureWallet(db, req.user.id);
    const va = await db('virtual_accounts')
      .where({ user_id: req.user.id, status: 'active' })
      .first();
    const [bearer, fees, walletLimits, vaCfg] = await Promise.all([
      getSetting(db, 'wallet.feeBearer'),
      getSetting(db, 'wallet.fees'),
      getSetting(db, 'wallet.limits'),
      getSetting(db, 'wallet.virtualAccounts'),
    ]);
    res.set('Cache-Control', 'no-store').json({
      balance: Number(wallet.balance),
      status: wallet.status,
      currency: 'NGN',
      virtualAccount: serializeVa(va) || null,
      virtualAccountsEnabled: Boolean(vaCfg.enabled),
      funding: { bearer, fees, limits: walletLimits },
    });
  });

  r.get('/wallet/quote', async (req, res) => {
    res.json(await quote(db, amountSchema.parse(req.query.amount)));
  });

  r.post('/wallet/fund', makeLimiter('sensitive', limits), async (req, res) => {
    const { amount } = z.object({ amount: amountSchema }).parse(req.body);
    const key = req.get('idempotency-key');
    if (key && !/^[A-Za-z0-9_-]{8,80}$/.test(key))
      throw new HttpError(400, 'BAD_IDEMPOTENCY_KEY', 'Invalid Idempotency-Key header.');
    const f = await initFunding(db, req.user, { amount }, key);
    res.status(201).json({ funding: serializeFunding(f) });
  });

  r.get('/wallet/fundings', async (req, res) => {
    const rows = await db('wallet_fundings')
      .where({ user_id: req.user.id })
      .orderBy('id', 'desc')
      .limit(20);
    res.json({ items: rows.map(serializeFunding) });
  });

  r.get('/wallet/fundings/:reference', async (req, res) => {
    res.set('Cache-Control', 'no-store').json({ funding: serializeFunding(await ownFunding(req)) });
  });

  r.post('/wallet/fundings/:reference/verify', async (req, res) => {
    const f = await ownFunding(req);
    await verifyFunding(db, f);
    const fresh = await db('wallet_fundings').where({ id: f.id }).first();
    const wallet = await db('wallets').where({ user_id: req.user.id }).first('balance');
    res.json({ funding: serializeFunding(fresh), balance: Number(wallet.balance) });
  });

  r.post('/wallet/virtual-account', makeLimiter('sensitive', limits), async (req, res) => {
    res
      .status(201)
      .json({ virtualAccount: serializeVa(await getOrCreateVirtualAccount(db, req.user)) });
  });

  r.get('/wallet/history', async (req, res) => {
    const q = z
      .object({
        type: z
          .enum([
            'funding',
            'purchase',
            'refund',
            'manual_credit',
            'manual_debit',
            'reversal',
            'bonus',
            'fee',
          ])
          .optional(),
        from: dateSchema.optional(),
        to: dateSchema.optional(),
        page: z.coerce.number().int().min(1).max(10_000).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(20),
      })
      .parse(req.query);
    res.set('Cache-Control', 'no-store').json(
      await walletHistory(db, req.user.id, {
        ...q,
        from: q.from && lagosStart(q.from),
        to: q.to && new Date(lagosStart(q.to).getTime() + 864e5),
      }),
    );
  });

  r.get('/wallet/statement', makeLimiter('sensitive', limits), async (req, res) => {
    const q = z
      .object({ from: dateSchema, to: dateSchema, format: z.enum(['csv', 'pdf']).default('pdf') })
      .parse(req.query);
    const from = lagosStart(q.from);
    const to = new Date(lagosStart(q.to).getTime() + 864e5);
    if (!(from < to) || to - from > 367 * 864e5) {
      throw new HttpError(422, 'BAD_RANGE', 'Choose a date range of up to one year.', {
        fields: { from: 'Up to one year' },
      });
    }
    const data = await statementData(db, req.user.id, { from, to });
    const name = `nine-energy-statement-${q.from}-to-${q.to}.${q.format}`;
    res.set('Cache-Control', 'no-store').attachment(name);
    if (q.format === 'csv') return res.type('text/csv; charset=utf-8').send(statementCsv(data));
    res.type('application/pdf').send(await statementPdf(data, { user: req.user, from, to }));
  });

  return r;
}
