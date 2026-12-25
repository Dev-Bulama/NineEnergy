import express from 'express';
import { z } from 'zod';
import {
  requireAuth,
  requireVerified,
  requireStaff,
  requirePermission,
} from '../middleware/auth.js';
import { audit } from '../auth/audit.js';
import { makeLimiter } from './limits.js';
import {
  withdrawalSettings,
  withdrawable,
  listBanks,
  resolveAccount,
  requestWithdrawal,
  myWithdrawals,
  listWithdrawals,
  approveWithdrawal,
  markPaidManually,
  rejectWithdrawal,
} from '../wallet/withdrawals.js';

/** Withdrawals of earnings: the customer's side and Admin › Wallets › Withdrawals. */
export function withdrawalsRouter({ db, limits }) {
  const r = express.Router();
  const auth = [requireAuth, requireVerified({ db })];

  r.get('/withdrawals', ...auth, async (req, res) => {
    const cfg = await withdrawalSettings(db);
    res.set('Cache-Control', 'no-store').json({
      enabled: cfg.enabled,
      fee: Number(cfg.fee),
      min: Number(cfg.min),
      maxPerDay: Number(cfg.maxPerDay),
      ...(await withdrawable(db, req.user.id)),
      items: await myWithdrawals(db, req.user.id),
    });
  });

  r.get('/withdrawals/banks', ...auth, async (_req, res) => {
    res.set('Cache-Control', 'private, max-age=3600').json({ items: await listBanks(db) });
  });

  r.post('/withdrawals/resolve', ...auth, makeLimiter('resolve', limits), async (req, res) => {
    res.json(await resolveAccount(db, req.body || {}));
  });

  r.post('/withdrawals', ...auth, makeLimiter('purchase', limits), async (req, res) => {
    const w = await requestWithdrawal(db, req.user, req.body || {});
    await audit(db, req, {
      action: 'withdrawal.request',
      entityType: 'withdrawal',
      entityId: w.id,
      after: { amount: w.amount, fee: w.fee, bank: w.bankName },
    });
    res.status(201).json(w);
  });

  // ── Admin ──
  const staff = [requireStaff({ db })];
  const read = [...staff, requirePermission('wallet.read')];
  const approve = [...staff, requirePermission('withdrawals.approve')];
  const ref = (req) =>
    z
      .string()
      .regex(/^WDR-[0-9A-Z-]{6,40}$/)
      .parse(req.params.reference);

  r.get('/admin/withdrawals', ...read, async (req, res) => {
    const q = z
      .object({
        status: z
          .enum(['pending', 'processing', 'paid', 'rejected', 'failed', 'all'])
          .default('pending'),
        page: z.coerce.number().int().min(1).default(1),
      })
      .parse(req.query);
    res.set('Cache-Control', 'no-store').json(await listWithdrawals(db, q));
  });

  r.post('/admin/withdrawals/:reference/approve', ...approve, async (req, res) => {
    const out = await approveWithdrawal(db, ref(req), req.user.id);
    await audit(db, req, {
      action: 'withdrawal.approve',
      entityType: 'withdrawal',
      entityId: out.id,
      after: { status: out.status, amount: out.amount },
    });
    res.json(out);
  });

  r.post('/admin/withdrawals/:reference/paid', ...approve, async (req, res) => {
    const body = z
      .object({ bankReference: z.string().trim().min(3, 'Enter the bank’s reference').max(120) })
      .parse(req.body || {});
    const out = await markPaidManually(db, ref(req), body, req.user.id);
    await audit(db, req, {
      action: 'withdrawal.paid_manually',
      entityType: 'withdrawal',
      entityId: out.id,
      after: { amount: out.amount, bankReference: body.bankReference },
    });
    res.json(out);
  });

  r.post('/admin/withdrawals/:reference/reject', ...approve, async (req, res) => {
    const body = z
      .object({ note: z.string().trim().min(3, 'Give a reason for the customer').max(255) })
      .parse(req.body || {});
    const out = await rejectWithdrawal(db, ref(req), body, req.user.id);
    await audit(db, req, {
      action: 'withdrawal.reject',
      entityType: 'withdrawal',
      entityId: out.id,
      after: { note: body.note },
    });
    res.json(out);
  });

  return r;
}
