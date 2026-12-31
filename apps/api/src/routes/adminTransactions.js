import express from 'express';
import { z } from 'zod';
import { requireStaff, requirePermission } from '../middleware/auth.js';
import { HttpError } from '../lib/errors.js';
import { sendCsv } from '../lib/csv.js';
import { sendXlsx } from '../lib/xlsx.js';
import { audit } from '../auth/audit.js';
import { lagosDate } from '../admin/period.js';
import { WALLET_EXPORTS, MAX_ROWS } from '../admin/walletExports.js';
import {
  listTransactions,
  exportTransactions,
  transactionDetail,
  revealSecrets,
  requeryOrder,
  resolveOrder,
  requestOrderRefund,
} from '../admin/transactions.js';
import {
  walletOverview,
  listFundings,
  listAdjustments,
  ledgerJournals,
  walletReconciliation,
} from '../admin/wallets.js';

const ymd = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .optional();
const page = z.coerce.number().int().min(1).max(100_000).default(1);
const pageSize = z.coerce.number().int().min(5).max(100).default(25);
const naira = z.coerce
  .number()
  .min(0)
  .max(100_000_000)
  .transform((n) => Math.round(n * 100))
  .optional();
const note = z.string().trim().min(3, 'Add a short note').max(255);
const ref = (req) => String(req.params.reference).slice(0, 40);

const txnFilters = z
  .object({
    q: z.string().trim().max(80).optional(),
    status: z
      .enum(['open', 'pending', 'processing', 'successful', 'failed', 'reversed'])
      .optional(),
    category: z
      .string()
      .regex(/^[a-z0-9-]{2,40}$/)
      .optional(),
    service: z
      .string()
      .regex(/^[a-z0-9-]{2,60}$/)
      .optional(),
    channel: z.enum(['web', 'ios', 'android', 'api', 'admin', 'schedule', 'bulk']).optional(),
    needsReview: z
      .enum(['1', 'true'])
      .transform(() => true)
      .optional(),
    user: z.uuid().optional(),
    from: ymd,
    to: ymd,
    minAmount: naira,
    maxAmount: naira,
    page,
    pageSize,
  })
  .refine((f) => !f.from || !f.to || f.from <= f.to, {
    message: 'The start date must be before the end date.',
    path: ['from'],
  });

/** Admin › Transactions and Admin › Wallets. */
export function adminTransactionsRouter({ db }) {
  const r = express.Router();
  r.use('/admin', requireStaff({ db }));
  const read = requirePermission('transactions.read');
  const manage = requirePermission('transactions.manage');
  const wallet = requirePermission('wallet.read');
  const noStore = (res) => res.set('Cache-Control', 'no-store');

  // ── Transactions ──
  r.get('/admin/transactions', read, async (req, res) => {
    noStore(res).json(await listTransactions(db, txnFilters.parse(req.query)));
  });

  r.get('/admin/transactions/export', read, async (req, res) => {
    const format = z.enum(['csv', 'xlsx']).default('csv').parse(req.query.format);
    const filters = txnFilters.parse(req.query);
    const { header, rows } = await exportTransactions(db, filters);
    await audit(db, req, {
      action: 'transactions.export',
      entityType: 'transaction',
      after: {
        format,
        rows: rows.length,
        filters: { ...filters, page: undefined, pageSize: undefined },
      },
    });
    const name = `transactions-${lagosDate()}`;
    if (format === 'xlsx') sendXlsx(res, `${name}.xlsx`, 'Transactions', header, rows);
    else sendCsv(res, `${name}.csv`, header, rows);
  });

  r.get('/admin/transactions/:reference', read, async (req, res) => {
    noStore(res).json({
      transaction: await transactionDetail(db, ref(req), { permissions: req.access.permissions }),
    });
  });

  r.post('/admin/transactions/:reference/reveal', manage, async (req, res) => {
    noStore(res).json(await revealSecrets(db, req, ref(req)));
  });

  r.post('/admin/transactions/:reference/requery', manage, async (req, res) => {
    res.json(await requeryOrder(db, req, ref(req)));
  });

  r.post('/admin/transactions/:reference/resolve', manage, async (req, res) => {
    const body = z.object({ note }).parse(req.body);
    res.json(await resolveOrder(db, req, ref(req), body));
  });

  r.post('/admin/transactions/:reference/refund', manage, async (req, res) => {
    const body = z.object({ note }).parse(req.body);
    res.status(201).json(await requestOrderRefund(db, req, ref(req), body));
  });

  // ── Wallets ──
  /**
   * CSV or Excel download of a Wallets tab, with that tab's filters, every page. Logged in the
   * audit trail like the transactions export.
   */
  r.get('/admin/wallet/export/:tab', wallet, async (req, res) => {
    const tab = z.enum(Object.keys(WALLET_EXPORTS)).parse(req.params.tab);
    const { format, ...raw } = req.query;
    const fmt = z.enum(['csv', 'xlsx']).default('csv').parse(format);
    const today = lagosDate();
    const filters = {
      overview: z.object({}),
      fundings: z.object({
        q: z.string().trim().max(80).optional(),
        status: z
          .enum(['initiated', 'pending', 'successful', 'failed', 'abandoned', 'review'])
          .optional(),
        channel: z.enum(['checkout', 'virtual_account']).optional(),
        from: ymd,
        to: ymd,
      }),
      adjustments: z.object({ status: z.enum(['pending', 'approved', 'rejected']).optional() }),
      withdrawals: z.object({
        status: z
          .enum(['pending', 'processing', 'paid', 'rejected', 'failed', 'all'])
          .default('all'),
      }),
      ledger: z.object({
        q: z.string().trim().max(80).optional(),
        type: z
          .string()
          .regex(/^[a-z_]{3,30}$/)
          .optional(),
        user: z.uuid().optional(),
        from: ymd,
        to: ymd,
      }),
      reconciliation: z.object({
        from: ymd.transform((v) => v || `${today.slice(0, 8)}01`),
        to: ymd.transform((v) => v || today),
      }),
    }[tab].parse(raw);
    if (filters.from && filters.to && filters.from > filters.to)
      throw new HttpError(422, 'VALIDATION_ERROR', 'The start date must be before the end date.', {
        fields: { from: 'Must be on or before the end date' },
      });
    const { sheet, header, rows } = await WALLET_EXPORTS[tab](db, filters);
    await audit(db, req, {
      action: 'wallet.export',
      entityType: 'wallet',
      after: { tab, format: fmt, rows: rows.length, capped: rows.length >= MAX_ROWS, filters },
    });
    const name = `wallets-${tab}-${today}`;
    if (fmt === 'xlsx') sendXlsx(res, `${name}.xlsx`, sheet, header, rows);
    else sendCsv(res, `${name}.csv`, header, rows);
  });

  r.get('/admin/wallet/overview', wallet, async (_req, res) => {
    noStore(res).json(await walletOverview(db));
  });

  r.get('/admin/wallet/fundings', wallet, async (req, res) => {
    const f = z
      .object({
        q: z.string().trim().max(80).optional(),
        status: z
          .enum(['initiated', 'pending', 'successful', 'failed', 'abandoned', 'review'])
          .optional(),
        channel: z.enum(['checkout', 'virtual_account']).optional(),
        from: ymd,
        to: ymd,
        page,
        pageSize,
      })
      .parse(req.query);
    noStore(res).json(await listFundings(db, f));
  });

  r.get('/admin/wallet/adjustments', wallet, async (req, res) => {
    const f = z
      .object({ status: z.enum(['pending', 'approved', 'rejected']).optional(), page, pageSize })
      .parse(req.query);
    noStore(res).json(await listAdjustments(db, f));
  });

  r.get('/admin/wallet/ledger', wallet, async (req, res) => {
    const f = z
      .object({
        q: z.string().trim().max(80).optional(),
        type: z
          .string()
          .regex(/^[a-z_]{3,30}$/)
          .optional(),
        user: z.uuid().optional(),
        from: ymd,
        to: ymd,
        page,
        pageSize: pageSize.default(20),
      })
      .parse(req.query);
    noStore(res).json(await ledgerJournals(db, f));
  });

  r.get('/admin/wallet/reconciliation', wallet, async (req, res) => {
    const today = lagosDate();
    const f = z
      .object({ from: ymd, to: ymd, format: z.enum(['json', 'csv']).default('json') })
      .parse(req.query);
    const from = f.from || `${today.slice(0, 8)}01`;
    const to = f.to || today;
    if (from > to)
      throw new HttpError(422, 'VALIDATION_ERROR', 'The start date must be before the end date.', {
        fields: { from: 'Must be on or before the end date' },
      });
    const report = await walletReconciliation(db, { from, to });
    if (f.format === 'csv') {
      await audit(db, req, { action: 'wallet.reconciliation_export', after: { from, to } });
      const n = (k) => (k / 100).toFixed(2);
      return sendCsv(
        res,
        `wallet-reconciliation-${from}-to-${to}.csv`,
        ['Line', 'Entries', 'Credits (NGN)', 'Debits (NGN)', 'Net (NGN)'],
        [
          ['Opening balance', '', '', '', n(report.opening)],
          ...report.movements.map((m) => [m.type, m.count, n(m.credits), n(m.debits), n(m.net)]),
          ['Closing balance', '', '', '', n(report.closing)],
          ['Balanced', '', '', '', report.balanced ? 'yes' : 'NO'],
        ],
      );
    }
    noStore(res).json(report);
  });

  return r;
}
