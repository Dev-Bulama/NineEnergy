import express from 'express';
import { z } from 'zod';
import { requireStaff, requirePermission } from '../middleware/auth.js';
import { audit } from '../auth/audit.js';
import { loadTarget } from '../admin/users.js';
import { listTierRequests, decideTierRequest } from '../reseller/tiers.js';
import { listKeys, revokeKey } from '../reseller/keys.js';
import { getEndpoint, recentDeliveries } from '../reseller/webhooks.js';

/** Admin: agent/reseller upgrade requests, and each reseller's keys and webhook. */
export function adminResellersRouter({ db }) {
  const r = express.Router();
  r.use('/admin', requireStaff({ db }));
  const read = requirePermission('users.read');
  const write = requirePermission('users.write');
  const noStore = (res) => res.set('Cache-Control', 'no-store');

  r.get('/admin/tier-requests', read, async (req, res) => {
    const q = z
      .object({
        status: z.enum(['pending', 'approved', 'rejected', 'cancelled']).default('pending'),
        page: z.coerce.number().int().min(1).max(10_000).default(1),
      })
      .parse(req.query);
    noStore(res).json(await listTierRequests(db, q));
  });

  const decide = (approve) => async (req, res) => {
    const { note } = z
      .object({
        note: approve
          ? z.string().trim().max(300).optional()
          : z.string().trim().min(3, 'Give the customer a short reason').max(300),
      })
      .parse(req.body || {});
    const { before, after } = await decideTierRequest(db, req.params.id, {
      approve,
      note,
      actorId: req.user.id,
    });
    await audit(db, req, {
      action: approve ? 'tier_request.approve' : 'tier_request.reject',
      entityType: 'tier_request',
      entityId: req.params.id,
      before,
      after,
    });
    res.json({ ok: true, status: after.status });
  };
  r.post('/admin/tier-requests/:id/approve', write, decide(true));
  r.post('/admin/tier-requests/:id/reject', write, decide(false));

  r.get('/admin/users/:id/developer', read, async (req, res) => {
    const user = await loadTarget(db, req, req.params.id);
    noStore(res).json({
      keys: await listKeys(db, user.id),
      webhook: await getEndpoint(db, user.id),
      deliveries: await recentDeliveries(db, user.id, { limit: 10 }),
    });
  });

  r.post('/admin/users/:id/api-keys/:keyId/revoke', write, async (req, res) => {
    const { reason } = z
      .object({ reason: z.string().trim().min(3, 'Give a short reason').max(255) })
      .parse(req.body || {});
    const user = await loadTarget(db, req, req.params.id, { write: true });
    const key = await revokeKey(db, req.params.keyId, { userId: user.id, actorId: req.user.id });
    await audit(db, req, {
      action: 'api_key.revoke',
      entityType: 'api_key',
      entityId: key.id,
      after: { name: key.name, prefix: key.prefix, user: user.public_id, reason },
    });
    res.json({ key });
  });

  return r;
}
