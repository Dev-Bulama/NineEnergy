import express from 'express';
import { z } from 'zod';
import { requireStaff, requirePermission } from '../middleware/auth.js';
import { HttpError } from '../lib/errors.js';
import { sendCsv } from '../lib/csv.js';
import { audit } from '../auth/audit.js';
import { walletHistory } from '../wallet/history.js';
import {
  listUsers,
  exportUsers,
  userDetail,
  userTransactions,
  loadTarget,
  setStatus,
  unlockUser,
  resetTwoFactor,
  resetPin,
  updateUser,
  viewAs,
  kycQueue,
  reviewKyc,
  deletionRequests,
  completeDeletion,
  rejectDeletion,
} from '../admin/users.js';

const page = z.coerce.number().int().min(1).max(10_000).default(1);
const pageSize = z.coerce.number().int().min(5).max(100).default(25);
const reason = z.string().trim().min(3, 'Give a short reason').max(255);

const listSchema = z.object({
  q: z.string().trim().max(80).optional(),
  status: z.enum(['active', 'suspended', 'banned', 'deleted']).optional(),
  kycTier: z.coerce.number().int().min(1).max(3).optional(),
  tier: z.enum(['customer', 'agent', 'reseller']).optional(),
  // Customers from the old app: all of them, or only those not confirmed yet.
  source: z.enum(['imported', 'unconfirmed']).optional(),
  role: z
    .string()
    .regex(/^[a-z_]{2,40}$/)
    .optional(),
  sort: z.enum(['newest', 'oldest', 'balance', 'lastLogin', 'name']).optional(),
  page,
  pageSize,
});

/** Admin › Users, KYC review and account deletion. */
export function adminUsersRouter({ db }) {
  const r = express.Router();
  r.use('/admin', requireStaff({ db }));
  const read = requirePermission('users.read');
  const write = requirePermission('users.write');
  const noStore = (res) => res.set('Cache-Control', 'no-store');

  r.get('/admin/users', read, async (req, res) => {
    noStore(res).json(await listUsers(db, listSchema.parse(req.query)));
  });

  r.get('/admin/users/export.csv', read, async (req, res) => {
    const filters = listSchema.parse(req.query);
    const rows = await exportUsers(db, filters);
    await audit(db, req, {
      action: 'users.export',
      entityType: 'user',
      after: { filters: { ...filters, page: undefined, pageSize: undefined }, rows: rows.length },
    });
    sendCsv(
      res,
      `users-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'ID',
        'Name',
        'Email',
        'Phone',
        'Status',
        'KYC tier',
        'Pricing tier',
        'Roles',
        'Wallet balance (NGN)',
        'Orders',
        '2FA',
        'Last sign-in',
        'Joined',
      ],
      rows.map((u) => [
        u.id,
        u.name,
        u.email,
        u.phone,
        u.status,
        u.kycTier,
        u.tier,
        u.roles.join(' '),
        (u.balance / 100).toFixed(2),
        u.orders,
        u.twoFactor ? 'on' : 'off',
        u.lastLoginAt,
        u.createdAt,
      ]),
    );
  });

  // ── KYC review ──
  r.get('/admin/kyc', requirePermission('kyc.review'), async (req, res) => {
    const q = z
      .object({
        status: z.enum(['pending', 'verified', 'rejected', 'failed', 'all']).default('pending'),
        tier: z.coerce.number().int().min(2).max(3).optional(),
        page,
        pageSize,
      })
      .parse(req.query);
    noStore(res).json(await kycQueue(db, q));
  });

  r.post('/admin/kyc/:id/decision', requirePermission('kyc.review'), async (req, res) => {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    const body = z
      .object({ approve: z.boolean(), note: z.string().trim().max(255).optional() })
      .parse(req.body);
    res.json(await reviewKyc(db, req, id, body));
  });

  // ── Account deletion requests ──
  r.get('/admin/deletion-requests', write, async (req, res) => {
    const status = z
      .enum(['pending', 'completed', 'rejected', 'cancelled', 'all'])
      .default('pending')
      .parse(req.query.status);
    noStore(res).json(await deletionRequests(db, { status }));
  });

  r.post('/admin/deletion-requests/:id/complete', write, async (req, res) => {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    res.json(await completeDeletion(db, req, id));
  });

  r.post('/admin/deletion-requests/:id/reject', write, async (req, res) => {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    const body = z.object({ reason }).parse(req.body);
    res.json(await rejectDeletion(db, req, id, body));
  });

  // ── One user ──
  r.get('/admin/users/:id', read, async (req, res) => {
    noStore(res).json({
      user: await userDetail(db, req.params.id, { permissions: req.access.permissions }),
    });
  });

  r.get('/admin/users/:id/transactions', read, async (req, res) => {
    const target = await loadTarget(db, req, req.params.id);
    const q = z
      .object({
        status: z.enum(['processing', 'pending', 'successful', 'failed', 'reversed']).optional(),
        page,
        pageSize: pageSize.default(20),
      })
      .parse(req.query);
    noStore(res).json(await userTransactions(db, target.id, q));
  });

  r.get('/admin/users/:id/wallet', requirePermission('wallet.read'), async (req, res) => {
    const target = await loadTarget(db, req, req.params.id);
    const q = z.object({ page, pageSize: pageSize.default(20) }).parse(req.query);
    noStore(res).json(await walletHistory(db, target.id, q));
  });

  r.patch('/admin/users/:id', write, async (req, res) => {
    const body = z
      .object({
        firstName: z.string().trim().min(1).max(80).optional(),
        lastName: z.string().trim().min(1).max(80).optional(),
        tier: z.enum(['customer', 'agent', 'reseller']).optional(),
        kycTier: z.number().int().min(1).max(3).optional(),
        reason: z.string().trim().max(255).optional(),
      })
      .strict()
      .parse(req.body);
    if (body.kycTier !== undefined && !req.access.permissions.includes('kyc.review'))
      throw new HttpError(403, 'FORBIDDEN', 'Changing the KYC tier needs KYC review access.');
    if (body.kycTier !== undefined && !body.reason)
      throw new HttpError(422, 'VALIDATION_ERROR', 'Say why the tier is changing.', {
        fields: { reason: 'Required when changing the KYC tier' },
      });
    const target = await loadTarget(db, req, req.params.id, { write: true });
    res.json(await updateUser(db, req, target, body));
  });

  r.post('/admin/users/:id/status', write, async (req, res) => {
    const body = z
      .object({
        status: z.enum(['active', 'suspended', 'banned']),
        reason: reason.optional(),
      })
      .parse(req.body);
    if (body.status !== 'active' && !body.reason)
      throw new HttpError(422, 'VALIDATION_ERROR', 'Give a reason.', {
        fields: { reason: 'Required' },
      });
    const target = await loadTarget(db, req, req.params.id, { write: true });
    res.json(await setStatus(db, req, target, body));
  });

  r.post('/admin/users/:id/unlock', write, async (req, res) => {
    const target = await loadTarget(db, req, req.params.id, { write: true });
    res.json(await unlockUser(db, req, target));
  });

  r.post('/admin/users/:id/reset-2fa', write, async (req, res) => {
    const body = z.object({ reason }).parse(req.body);
    const target = await loadTarget(db, req, req.params.id, { write: true });
    res.json(await resetTwoFactor(db, req, target, body));
  });

  r.post('/admin/users/:id/reset-pin', write, async (req, res) => {
    const body = z.object({ reason }).parse(req.body);
    const target = await loadTarget(db, req, req.params.id, { write: true });
    res.json(await resetPin(db, req, target, body));
  });

  r.get('/admin/users/:id/view-as', requirePermission('users.impersonate'), async (req, res) => {
    const target = await loadTarget(db, req, req.params.id);
    noStore(res).json(await viewAs(db, req, target));
  });

  return r;
}
