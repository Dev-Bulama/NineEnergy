import express from 'express';
import { z } from 'zod';
import { requireStaff, requirePermission } from '../middleware/auth.js';
import { checkLedgerIntegrity } from '../wallet/ledger.js';
import { requestAdjustment, decideAdjustment } from '../wallet/adjustments.js';
import { describeIntegration, getIntegration, saveIntegration } from '../integrations/store.js';
import { HttpError } from '../lib/errors.js';
import { audit } from '../auth/audit.js';

/** Admin money endpoints. Full screens arrive with the admin panel (Stage 7). */
export function adminWalletRouter({ db }) {
  const r = express.Router();
  const staff = requireStaff({ db });

  r.get('/admin/wallet/integrity', staff, requirePermission('wallet.read'), async (_req, res) => {
    res.set('Cache-Control', 'no-store').json(await checkLedgerIntegrity(db));
  });

  r.get('/admin/fundings', staff, requirePermission('wallet.read'), async (req, res) => {
    const status = z
      .enum(['initiated', 'pending', 'successful', 'failed', 'abandoned', 'review'])
      .optional()
      .parse(req.query.status);
    const q = db('wallet_fundings as f')
      .join('users as u', 'u.id', 'f.user_id')
      .orderBy('f.id', 'desc')
      .limit(100);
    if (status) q.where('f.status', status);
    const rows = await q.select(
      'f.reference',
      'f.channel',
      'f.amount',
      'f.fee',
      'f.gross',
      'f.status',
      'f.failure_reason',
      'f.created_at',
      'f.paid_at',
      'u.email',
      'u.public_id as userId',
    );
    res.json({
      items: rows.map((x) => ({
        ...x,
        amount: Number(x.amount),
        fee: Number(x.fee),
        gross: Number(x.gross),
      })),
    });
  });

  r.get('/admin/wallet-adjustments', staff, requirePermission('wallet.read'), async (req, res) => {
    const status = z.enum(['pending', 'approved', 'rejected']).optional().parse(req.query.status);
    const q = db('manual_adjustments as a')
      .join('users as u', 'u.id', 'a.user_id')
      .join('users as m', 'm.id', 'a.requested_by')
      .leftJoin('users as c', 'c.id', 'a.decided_by')
      .orderBy('a.id', 'desc')
      .limit(100);
    if (status) q.where('a.status', status);
    const rows = await q.select(
      'a.id',
      'a.direction',
      'a.amount',
      'a.reason',
      'a.status',
      'a.created_at',
      'a.decided_at',
      'a.decision_note',
      'u.email as userEmail',
      'u.public_id as userId',
      'm.email as requestedBy',
      'c.email as decidedBy',
    );
    res.json({ items: rows.map((x) => ({ ...x, amount: Number(x.amount) })) });
  });

  r.post(
    '/admin/wallet-adjustments',
    staff,
    requirePermission('wallet.credit.request'),
    async (req, res) => {
      const input = z
        .object({
          userId: z.uuid(),
          direction: z.enum(['credit', 'debit']),
          amount: z.number().int().positive().max(1_000_000_000),
          reason: z.string().trim().min(5, 'Give a clear reason').max(255),
        })
        .parse(req.body);
      const adj = await requestAdjustment(db, req, input);
      res.status(201).json({ adjustment: { ...adj, amount: Number(adj.amount) } });
    },
  );

  for (const action of ['approve', 'reject']) {
    r.post(
      `/admin/wallet-adjustments/:id/${action}`,
      staff,
      requirePermission('wallet.credit.approve'),
      async (req, res) => {
        const id = z.coerce.number().int().positive().parse(req.params.id);
        const { note } = z
          .object({ note: z.string().trim().max(255).optional() })
          .parse(req.body ?? {});
        const adj = await decideAdjustment(db, req, id, { approve: action === 'approve', note });
        res.json({ adjustment: { ...adj, amount: Number(adj.amount) } });
      },
    );
  }

  r.get(
    '/admin/integrations/paystack',
    staff,
    requirePermission('integrations.manage'),
    async (_req, res) => {
      res.set('Cache-Control', 'no-store').json(await describeIntegration(db, 'paystack'));
    },
  );

  r.put(
    '/admin/integrations/paystack',
    staff,
    requirePermission('integrations.manage'),
    async (req, res) => {
      const input = z
        .object({
          enabled: z.boolean(),
          mode: z.enum(['test', 'live']),
          secrets: z
            .object({
              secretKey: z
                .string()
                .regex(
                  /^sk_(test|live)_[A-Za-z0-9]+$/,
                  'Paste the secret key (sk_test_… or sk_live_…)',
                )
                .optional()
                .or(z.literal('')),
            })
            .default({}),
          public: z
            .object({
              publicKey: z
                .string()
                .regex(/^pk_(test|live)_[A-Za-z0-9]+$/)
                .optional()
                .or(z.literal('')),
            })
            .default({}),
        })
        .parse(req.body);
      const before = await describeIntegration(db, 'paystack');
      const current = await getIntegration(db, 'paystack');
      const key = input.secrets.secretKey || current.secrets.secretKey || '';
      if (input.enabled && !key)
        throw new HttpError(
          422,
          'VALIDATION_ERROR',
          'Add the secret key before switching Paystack on.',
          {
            fields: { secretKey: 'Paste the secret key (sk_test_… or sk_live_…)' },
          },
        );
      // The key says which mode it is: a test key with "Live" picked would never take payments.
      if (key.startsWith('sk_test_')) input.mode = 'test';
      else if (key.startsWith('sk_live_')) input.mode = 'live';
      const pk = input.public.publicKey;
      if (pk && key && pk.slice(3, 7) !== key.slice(3, 7))
        throw new HttpError(
          422,
          'VALIDATION_ERROR',
          'The public and secret keys are from different modes.',
          {
            fields: {
              publicKey: `Use the ${key.slice(3, 7)} public key (pk_${key.slice(3, 7)}_…)`,
            },
          },
        );
      await saveIntegration(db, 'paystack', input, req.user.id);
      const after = await describeIntegration(db, 'paystack');
      await audit(db, req, {
        action: 'integration.update',
        entityType: 'integration',
        entityId: 'paystack',
        before,
        after,
      });
      res.json(after);
    },
  );

  return r;
}
