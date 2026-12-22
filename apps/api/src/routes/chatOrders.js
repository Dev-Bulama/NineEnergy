import express from 'express';
import { z } from 'zod';
import { requireStaff, requirePermission } from '../middleware/auth.js';
import { rateLimit } from 'express-rate-limit';
import {
  requireChatOrdersKey,
  recordChatOrder,
  listChatOrders,
  keyStatus,
  issueKey,
  revokeKey,
  rematch,
} from '../chat/orders.js';

export function chatOrdersRouter({ db }) {
  const r = express.Router();

  // From the chat-widget provider's server.
  r.post(
    '/integrations/chat-orders',
    rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: 'draft-8', legacyHeaders: false }),
    requireChatOrdersKey({ db }),
    async (req, res) => {
      const out = await recordChatOrder(db, req.body);
      res.status(out.created ? 201 : 200).json(out.order);
    },
  );

  // Admin › Chat orders (anyone who can see transactions).
  const read = [requireStaff({ db }), requirePermission('transactions.read')];
  r.get('/admin/chat-orders', ...read, async (req, res) => {
    const q = z
      .object({
        q: z.string().trim().max(80).optional(),
        status: z.enum(['pending', 'successful', 'failed', 'refunded']).optional(),
        matched: z.enum(['yes', 'no']).optional(),
        user: z.string().uuid().optional(),
        days: z.coerce
          .number()
          .int()
          .refine((d) => [7, 30, 90].includes(d))
          .optional(),
        page: z.coerce.number().int().min(1).max(1000).default(1),
      })
      .parse(req.query);
    res.set('Cache-Control', 'no-store').json(await listChatOrders(db, q));
  });
  r.post('/admin/chat-orders/rematch', ...read, async (req, res) => {
    res.json(await rematch(db, req));
  });

  // The key is a credential: Super Admin (integrations.manage).
  const keys = [requireStaff({ db }), requirePermission('integrations.manage')];
  r.get('/admin/chat-orders/key', ...keys, async (_req, res) => {
    res.set('Cache-Control', 'no-store').json(await keyStatus(db));
  });
  r.post('/admin/chat-orders/key', ...keys, async (req, res) => {
    res
      .set('Cache-Control', 'no-store')
      .status(201)
      .json(await issueKey(db, req));
  });
  r.delete('/admin/chat-orders/key', ...keys, async (req, res) => {
    res.json(await revokeKey(db, req));
  });

  return r;
}
