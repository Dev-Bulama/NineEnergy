import express from 'express';
import { requireStaff, requirePermission } from '../middleware/auth.js';
import { z } from 'zod';
import { serializeUser } from '../auth/users.js';
import { dashboard, balances } from '../admin/dashboard.js';

const ymd = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .optional();

/**
 * /admin API. Every route is staff-only; individual routes add requirePermission(...).
 * Stage 7 fills this in (users, transactions, wallets, catalogue, settings, …).
 */
export function adminRouter({ db }) {
  const r = express.Router();
  r.use('/admin', requireStaff({ db }));

  r.get('/admin/me', async (req, res) => {
    res.set('Cache-Control', 'no-store').json({ user: await serializeUser(db, req.user) });
  });

  r.get('/admin/dashboard', requirePermission('dashboard.view'), async (req, res) => {
    const q = z.object({ from: ymd, to: ymd }).parse(req.query);
    res.set('Cache-Control', 'no-store').json(await dashboard(db, q));
  });

  r.get('/admin/dashboard/balances', requirePermission('dashboard.view'), async (req, res) => {
    res
      .set('Cache-Control', 'no-store')
      .json(await balances(db, { refresh: req.query.refresh === '1' }));
  });

  /** Header search: users by name/email/phone, transactions by reference/beneficiary. */
  r.get('/admin/search', async (req, res) => {
    const q = z.string().trim().min(2).max(80).parse(req.query.q);
    const have = new Set(req.access.permissions);
    const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    const out = { users: [], transactions: [] };
    if (have.has('users.read')) {
      const digits = q.replace(/\D/g, '');
      const rows = await db('users')
        .where((w) => {
          w.where('email', 'like', like)
            .orWhereRaw("CONCAT(first_name, ' ', last_name) LIKE ?", [like])
            .orWhere('public_id', q);
          if (digits.length >= 4) w.orWhere('phone', 'like', `%${digits.replace(/^0/, '')}%`);
        })
        .orderBy('id', 'desc')
        .limit(6)
        .select('public_id', 'first_name', 'last_name', 'email', 'phone', 'status');
      out.users = rows.map((u) => ({
        id: u.public_id,
        name: `${u.first_name} ${u.last_name}`,
        email: u.email,
        phone: u.phone,
        status: u.status,
      }));
    }
    if (have.has('transactions.read')) {
      const rows = await db('transactions')
        .where((w) =>
          w
            .where('reference', q)
            .orWhere('request_id', q)
            .orWhere('beneficiary', 'like', like)
            .orWhere('reference', 'like', like),
        )
        .orderBy('id', 'desc')
        .limit(6)
        .select('reference', 'beneficiary', 'total', 'status', 'created_at');
      out.transactions = rows.map((t) => ({
        reference: t.reference,
        beneficiary: t.beneficiary,
        total: Number(t.total),
        status: t.status,
        createdAt: t.created_at,
      }));
    }
    res.set('Cache-Control', 'no-store').json(out);
  });

  r.get('/admin/audit-logs', requirePermission('audit.read'), async (req, res) => {
    const rows = await db('audit_logs as a')
      .leftJoin('users as u', 'u.id', 'a.actor_id')
      .orderBy('a.id', 'desc')
      .limit(Math.min(Number(req.query.limit) || 50, 200))
      .select(
        'a.id',
        'a.action',
        'a.entity_type',
        'a.entity_id',
        'a.ip',
        'a.created_at',
        'u.email as actor_email',
      );
    res.json({ items: rows });
  });

  return r;
}
