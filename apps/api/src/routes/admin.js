import express from 'express';
import { requireStaff, requirePermission } from '../middleware/auth.js';
import { serializeUser } from '../auth/users.js';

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
