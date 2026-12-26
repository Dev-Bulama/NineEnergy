import express from 'express';
import { z } from 'zod';
import {
  requireAuth,
  requireVerified,
  requireStaff,
  requirePermission,
} from '../middleware/auth.js';
import { audit } from '../auth/audit.js';
import { sendCsv } from '../lib/csv.js';
import {
  joinAsMarketer,
  listFilters,
  listMarketers,
  marketerDashboard,
  marketerDetail,
  marketerSignupsExport,
  updateMarketer,
  updateSchema,
} from '../marketers/index.js';

/** Joining as a marketer, the marketer's own page, and Admin › Marketers. */
export function marketersRouter({ db }) {
  const r = express.Router();

  const customer = [requireAuth, requireVerified({ db })];

  r.post('/marketer/join', ...customer, async (req, res) => {
    const m = await joinAsMarketer(db, req.user, req.body || {});
    await audit(db, req, {
      action: 'marketer.join',
      entityType: 'marketer',
      entityId: m.public_id,
      after: { code: m.code, state: m.state },
    });
    res.status(201).json(await marketerDashboard(db, req.user.id));
  });

  r.get('/marketer/me', ...customer, async (req, res) => {
    const { page } = z.object({ page: z.coerce.number().int().min(1).default(1) }).parse(req.query);
    res.set('Cache-Control', 'no-store').json(await marketerDashboard(db, req.user.id, { page }));
  });

  const ops = [requireStaff({ db }), requirePermission('marketers.manage')];
  const id = (req) => z.uuid().parse(req.params.id);
  const range = z.object({
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    page: z.coerce.number().int().min(1).default(1),
  });

  r.get('/admin/marketers', ...ops, async (req, res) => {
    res
      .set('Cache-Control', 'no-store')
      .json(await listMarketers(db, listFilters.parse(req.query)));
  });

  r.get('/admin/marketers/:id', ...ops, async (req, res) => {
    res
      .set('Cache-Control', 'no-store')
      .json(await marketerDetail(db, id(req), range.parse(req.query)));
  });

  r.get('/admin/marketers/:id/signups.csv', ...ops, async (req, res) => {
    const { from, to } = range.parse(req.query);
    const { marketer, rows } = await marketerSignupsExport(db, id(req), { from, to });
    await audit(db, req, {
      action: 'marketer.export',
      entityType: 'marketer',
      entityId: marketer.public_id,
      after: { rows: rows.length },
    });
    sendCsv(
      res,
      `marketer-${marketer.code}-signups-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Customer ID', 'Name', 'Email', 'Phone', 'Signed up', 'Verified', 'Purchases', 'Status'],
      rows.map((u) => [
        u.customerId,
        u.name,
        u.email,
        u.phone,
        new Date(u.joinedAt).toISOString(),
        u.verified ? 'yes' : 'no',
        u.purchases,
        u.status,
      ]),
    );
  });

  r.put('/admin/marketers/:id', ...ops, async (req, res) => {
    const { before, after } = await updateMarketer(
      db,
      id(req),
      updateSchema.parse(req.body || {}),
      req.user.id,
    );
    await audit(db, req, {
      action: 'marketer.update',
      entityType: 'marketer',
      entityId: after.id,
      before,
      after: { status: after.status },
    });
    res.json(after);
  });

  return r;
}
