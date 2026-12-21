import express from 'express';
import { z } from 'zod';
import { requireStaff, requirePermission } from '../middleware/auth.js';
import {
  listBroadcasts,
  getBroadcast,
  createBroadcast,
  updateBroadcast,
  cancelBroadcast,
  sendNow,
  countSegment,
  listTemplates,
  messageLog,
} from '../admin/broadcasts.js';

const segment = z
  .object({
    audience: z.enum(['all', 'active_30d', 'inactive_30d', 'new_7d']).default('all'),
    kycTier: z.number().int().min(1).max(3).nullable().optional(),
    tier: z.enum(['customer', 'agent', 'reseller']).nullable().optional(),
    minBalance: z.number().int().min(0).nullable().optional(),
  })
  .strict();
const fields = {
  title: z.string().trim().min(3).max(150),
  body: z.string().trim().min(3).max(500),
  link: z
    .string()
    .trim()
    .regex(/^\/[A-Za-z0-9/_?=&.-]*$/, 'An in-app path such as /app/buy/airtime')
    .max(255)
    .nullable(),
  kind: z.enum(['offer', 'service']),
  segment,
  channels: z
    .object({ email: z.boolean().default(false), sms: z.boolean().default(false) })
    .strict(),
  scheduledAt: z.string().datetime({ offset: true }).nullable(),
};
const create = z.object({
  ...fields,
  link: fields.link.default(null),
  kind: fields.kind.default('offer'),
  channels: fields.channels.default({ email: false, sms: false }),
  scheduledAt: fields.scheduledAt.default(null),
});
const update = z.object(fields).partial().strict();
const id = z.coerce.number().int().positive();

/** Admin › Notifications: broadcasts, templates and the delivery log. */
export function adminNotificationsRouter({ db }) {
  const r = express.Router();
  r.use('/admin', requireStaff({ db }));
  const can = requirePermission('notifications.broadcast');
  const noStore = (res) => res.set('Cache-Control', 'no-store');

  r.get('/admin/broadcasts', can, async (req, res) => {
    const q = z
      .object({
        status: z.enum(['draft', 'scheduled', 'sending', 'sent', 'cancelled']).optional(),
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(5).max(100).default(25),
      })
      .parse(req.query);
    noStore(res).json(await listBroadcasts(db, q));
  });
  r.post('/admin/broadcasts/preview', can, async (req, res) => {
    res.json({ recipients: await countSegment(db, segment.parse(req.body?.segment || {})) });
  });
  r.post('/admin/broadcasts', can, async (req, res) => {
    res.status(201).json(await createBroadcast(db, req, create.parse(req.body)));
  });
  r.get('/admin/broadcasts/:id', can, async (req, res) => {
    noStore(res).json(await getBroadcast(db, id.parse(req.params.id)));
  });
  r.patch('/admin/broadcasts/:id', can, async (req, res) => {
    res.json(await updateBroadcast(db, req, id.parse(req.params.id), update.parse(req.body)));
  });
  r.post('/admin/broadcasts/:id/send', can, async (req, res) => {
    res.status(202).json(await sendNow(db, req, id.parse(req.params.id)));
  });
  r.post('/admin/broadcasts/:id/cancel', can, async (req, res) => {
    res.json(await cancelBroadcast(db, req, id.parse(req.params.id)));
  });

  r.get('/admin/message-templates', can, (_req, res) => {
    res.json({ items: listTemplates() });
  });
  r.get('/admin/message-log', can, async (req, res) => {
    const q = z
      .object({
        channel: z.enum(['email', 'sms']).optional(),
        status: z.enum(['sent', 'failed', 'captured', 'logged']).optional(),
        template: z
          .string()
          .regex(/^[a-z_]{2,40}$/)
          .optional(),
        broadcastId: z.coerce.number().int().positive().optional(),
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(10).max(100).default(50),
      })
      .parse(req.query);
    noStore(res).json(await messageLog(db, q));
  });

  return r;
}
