import express from 'express';
import { z } from 'zod';
import { requireStaff, requirePermission } from '../middleware/auth.js';
import {
  listInbox,
  ticketDetail,
  staffReply,
  updateTicket,
  supportAgents,
  addInternalNote,
  staffActivity,
  staffMessages,
  listCanned,
  createCanned,
  updateCanned,
  deleteCanned,
} from '../admin/support.js';
import { getSetting } from '../services/settings.js';

const STATUS = ['open', 'awaiting_customer', 'awaiting_support', 'resolved', 'closed'];
const file = z.object({
  fileName: z.string().trim().max(190).optional(),
  contentBase64: z.string().min(1).max(7_000_000),
});
const ref = z.string().trim().max(20);
const id = z.coerce.number().int().positive();
const canned = z.object({
  title: z.string().trim().min(2).max(80),
  body: z.string().trim().min(2).max(5000),
});

/** Admin › Support inbox. */
export function adminSupportRouter({ db }) {
  const r = express.Router();
  r.use('/admin', requireStaff({ db }));
  const manage = requirePermission('support.manage');
  const noStore = (res) => res.set('Cache-Control', 'no-store');

  r.get('/admin/tickets', manage, async (req, res) => {
    const filters = z
      .object({
        status: z.enum(['open', ...STATUS]).optional(),
        assignee: z
          .string()
          .regex(/^(me|unassigned|[0-9a-f-]{36})$/)
          .optional(),
        priority: z.enum(['low', 'normal', 'high']).optional(),
        category: z.enum(['transaction', 'wallet', 'account', 'kyc', 'other']).optional(),
        q: z.string().trim().max(80).optional(),
        repliedBy: z.string().uuid().optional(),
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(5).max(100).default(25),
      })
      .parse(req.query);
    noStore(res).json(await listInbox(db, req.user, filters));
  });

  r.get('/admin/support/agents', manage, async (_req, res) => {
    const [agents, sla] = await Promise.all([supportAgents(db), getSetting(db, 'support.sla')]);
    noStore(res).json({ agents: agents.map(({ id: aid, name }) => ({ id: aid, name })), sla });
  });

  r.get('/admin/tickets/:ref', manage, async (req, res) => {
    noStore(res).json(await ticketDetail(db, req.user, ref.parse(req.params.ref)));
  });

  r.post('/admin/tickets/:ref/reply', manage, async (req, res) => {
    const body = z
      .object({
        message: z.string().trim().min(1).max(5000),
        status: z.enum(['awaiting_customer', 'resolved', 'closed']).optional(),
        attachments: z.array(file).max(3).optional(),
      })
      .parse(req.body);
    res.json(await staffReply(db, req, ref.parse(req.params.ref), body));
  });

  r.post('/admin/tickets/:ref/notes', manage, async (req, res) => {
    const body = z
      .object({ message: z.string().trim().min(1).max(5000) })
      .strict()
      .parse(req.body);
    res.status(201).json(await addInternalNote(db, req, ref.parse(req.params.ref), body));
  });

  // Supervisors (support.oversee): what each agent is saying to customers.
  const oversee = requirePermission('support.oversee');
  r.get('/admin/support/activity', oversee, async (req, res) => {
    const { days } = z
      .object({
        days: z.coerce
          .number()
          .int()
          .refine((d) => [7, 30, 90].includes(d))
          .default(30),
      })
      .parse(req.query);
    noStore(res).json(await staffActivity(db, { days }));
  });
  r.get('/admin/support/activity/:staffId', oversee, async (req, res) => {
    const { page } = z
      .object({ page: z.coerce.number().int().min(1).max(1000).default(1) })
      .parse(req.query);
    const staffId = z.string().uuid().parse(req.params.staffId);
    noStore(res).json(await staffMessages(db, staffId, { page }));
  });

  r.patch('/admin/tickets/:ref', manage, async (req, res) => {
    const body = z
      .object({
        status: z.enum(STATUS).optional(),
        priority: z.enum(['low', 'normal', 'high']).optional(),
        assignedTo: z.string().uuid().nullable().optional(),
      })
      .strict()
      .parse(req.body);
    res.json(await updateTicket(db, req, ref.parse(req.params.ref), body));
  });

  r.get('/admin/canned-replies', manage, async (_req, res) => {
    noStore(res).json({ items: await listCanned(db) });
  });
  r.post('/admin/canned-replies', manage, async (req, res) => {
    res.status(201).json(await createCanned(db, req, canned.parse(req.body)));
  });
  r.patch('/admin/canned-replies/:id', manage, async (req, res) => {
    res.json(
      await updateCanned(db, req, id.parse(req.params.id), canned.partial().parse(req.body)),
    );
  });
  r.delete('/admin/canned-replies/:id', manage, async (req, res) => {
    await deleteCanned(db, req, id.parse(req.params.id));
    res.status(204).end();
  });

  return r;
}
