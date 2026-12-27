import express from 'express';
import { z } from 'zod';
import {
  requireAuth,
  requireVerified,
  requireStaff,
  requirePermission,
} from '../middleware/auth.js';
import { audit } from '../auth/audit.js';
import {
  createDraw,
  customerHistory,
  enterDraw,
  listDraws,
  listProgress,
  myStars,
  progressFilters,
  runDraw,
} from '../stars/index.js';

/** Gold Stars: the customer's stars and entries, and Admin › Promotions › Gold Stars. */
export function starsRouter({ db }) {
  const r = express.Router();
  const customer = [requireAuth, requireVerified({ db })];

  r.get('/stars', ...customer, async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await myStars(db, req.user.id));
  });
  r.post('/stars/enter', ...customer, async (req, res) => {
    const out = await enterDraw(db, req.user.id);
    await audit(db, req, {
      action: 'stars.enter',
      entityType: 'star_entry',
      entityId: out.id,
      after: { draw: out.draw.id },
    });
    res.status(201).json({ ...out, stars: await myStars(db, req.user.id) });
  });

  const ops = [requireStaff({ db }), requirePermission('promotions.manage')];
  const uuid = (v) => z.uuid().parse(v);
  r.get('/admin/stars/progress', ...ops, async (req, res) => {
    res
      .set('Cache-Control', 'no-store')
      .json(await listProgress(db, progressFilters.parse(req.query)));
  });
  r.get('/admin/stars/customers/:id', ...ops, async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await customerHistory(db, uuid(req.params.id)));
  });
  r.get('/admin/stars/draws', ...ops, async (_req, res) => {
    res.set('Cache-Control', 'no-store').json(await listDraws(db));
  });
  r.post('/admin/stars/draws', ...ops, async (req, res) => {
    const d = await createDraw(db, req.user.id, req.body || {});
    await audit(db, req, {
      action: 'stars.draw.create',
      entityType: 'star_draw',
      entityId: d.id,
      after: { title: d.title, prize: d.prize, winners: d.winners, closesAt: d.closesAt },
    });
    res.status(201).json(d);
  });
  r.post('/admin/stars/draws/:id/run', ...ops, async (req, res) => {
    const d = await runDraw(db, req.user.id, uuid(req.params.id));
    await audit(db, req, {
      action: 'stars.draw.run',
      entityType: 'star_draw',
      entityId: d.id,
      after: { winners: d.winnersList.map((w) => w.userId) },
    });
    res.json(d);
  });

  return r;
}
