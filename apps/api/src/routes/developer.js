import express from 'express';
import { requireAuth, requireVerified } from '../middleware/auth.js';
import { audit } from '../auth/audit.js';
import { listKeys, createKey, revokeKey } from '../reseller/keys.js';
import { myTierRequest, requestTier, cancelTierRequest } from '../reseller/tiers.js';
import {
  getEndpoint,
  saveEndpoint,
  rotateSecret,
  deleteEndpoint,
  sendTest,
  recentDeliveries,
  EVENTS,
} from '../reseller/webhooks.js';
import { getSetting } from '../services/settings.js';

/** Settings › Developers: upgrade requests, API keys and the webhook endpoint. */
export function developerRouter({ db }) {
  const r = express.Router();
  const auth = [requireAuth, requireVerified({ db })];
  const noStore = (res) => res.set('Cache-Control', 'no-store');

  r.get('/me/developer', ...auth, async (req, res) => {
    const cfg = await getSetting(db, 'resellerApi');
    noStore(res).json({
      tier: req.user.tier,
      apiEnabled: cfg.enabled,
      requestsPerMinute: cfg.requestsPerMinute,
      request: await myTierRequest(db, req.user.id),
      keys: await listKeys(db, req.user.id),
      webhook: await getEndpoint(db, req.user.id),
      events: EVENTS,
      deliveries: await recentDeliveries(db, req.user.id),
    });
  });

  r.post('/me/tier-request', ...auth, async (req, res) => {
    const request = await requestTier(db, req.user, req.body);
    await audit(db, req, {
      action: 'tier_request.create',
      entityType: 'tier_request',
      entityId: request.id,
      after: { tier: request.tier, businessName: request.businessName },
    });
    res.status(201).json({ request });
  });

  r.delete('/me/tier-request', ...auth, async (req, res) => {
    await cancelTierRequest(db, req.user.id);
    res.json({ request: await myTierRequest(db, req.user.id) });
  });

  r.post('/me/api-keys', ...auth, async (req, res) => {
    const { key, secret } = await createKey(db, req.user, req.body);
    await audit(db, req, {
      action: 'api_key.create',
      entityType: 'api_key',
      entityId: key.id,
      after: {
        name: key.name,
        prefix: key.prefix,
        scopes: key.scopes,
        ipAllowlist: key.ipAllowlist,
      },
    });
    noStore(res).status(201).json({ key, secret });
  });

  r.delete('/me/api-keys/:id', ...auth, async (req, res) => {
    const key = await revokeKey(db, req.params.id, { userId: req.user.id, actorId: req.user.id });
    await audit(db, req, {
      action: 'api_key.revoke',
      entityType: 'api_key',
      entityId: key.id,
      after: { name: key.name, prefix: key.prefix, by: 'owner' },
    });
    res.json({ key });
  });

  r.put('/me/webhook', ...auth, async (req, res) => {
    const out = await saveEndpoint(db, req.user, req.body);
    await audit(db, req, {
      action: 'webhook.save',
      entityType: 'webhook_endpoint',
      entityId: req.user.id,
      after: out.endpoint,
    });
    noStore(res).json(out);
  });

  r.post('/me/webhook/rotate', ...auth, async (req, res) => {
    const out = await rotateSecret(db, req.user);
    await audit(db, req, {
      action: 'webhook.rotate',
      entityType: 'webhook_endpoint',
      entityId: req.user.id,
    });
    noStore(res).json(out);
  });

  r.post('/me/webhook/test', ...auth, async (req, res) => {
    res.json({ result: await sendTest(db, req.user.id) });
  });

  r.delete('/me/webhook', ...auth, async (req, res) => {
    await deleteEndpoint(db, req.user.id);
    await audit(db, req, {
      action: 'webhook.delete',
      entityType: 'webhook_endpoint',
      entityId: req.user.id,
    });
    res.json({ ok: true });
  });

  return r;
}
