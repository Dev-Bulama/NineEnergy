import express from 'express';
import { requireAuth, requireVerified } from '../middleware/auth.js';
import { audit } from '../auth/audit.js';
import { loyaltySummary, redeemPoints } from '../promotions/loyalty.js';

/** Loyalty points: balance, history and redemption into the wallet. */
export function loyaltyRouter({ db }) {
  const r = express.Router();
  const auth = [requireAuth, requireVerified({ db })];
  r.get('/me/loyalty', ...auth, async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await loyaltySummary(db, req.user.id));
  });
  r.post('/me/loyalty/redeem', ...auth, async (req, res) => {
    const out = await redeemPoints(db, req.user, req.body || {});
    await audit(db, req, {
      action: 'loyalty.redeem',
      entityType: 'user',
      entityId: req.user.id,
      after: out,
    });
    res.json({ ...out, summary: await loyaltySummary(db, req.user.id) });
  });
  return r;
}
