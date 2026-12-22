import express from 'express';
import { z } from 'zod';
import { requireStaff } from '../middleware/auth.js';
import {
  staffDirectory,
  createThread,
  getThread,
  replyThread,
  acknowledge,
  listThreads,
  unreadCount,
} from '../staff/messages.js';

const body = z.string().trim().min(1, 'Write a message').max(5000);
const threadId = z.string().uuid();

/** Admin › Messages: internal staff conversations and announcements (any staff member). */
export function adminMessagesRouter({ db }) {
  const r = express.Router();
  r.use('/admin/messages', requireStaff({ db }));
  const noStore = (res) => res.set('Cache-Control', 'no-store');

  r.get('/admin/messages', async (req, res) => {
    const q = z
      .object({
        page: z.coerce.number().int().min(1).max(1000).default(1),
        filter: z.enum(['all', 'unread', 'announcements']).default('all'),
      })
      .parse(req.query);
    noStore(res).json(await listThreads(db, req.user, q));
  });

  r.get('/admin/messages/unread', async (req, res) => {
    noStore(res).json({ count: await unreadCount(db, req.user) });
  });

  r.get('/admin/messages/staff', async (req, res) => {
    const { staff, roles } = await staffDirectory(db);
    noStore(res).json({
      staff: staff
        .filter((s) => s._id !== Number(req.user.id))
        .map(({ id, name, roles: rs }) => ({ id, name, roles: rs.map((x) => x.label) })),
      roles,
      canAnnounce: req.access.permissions.includes('staff.announce'),
    });
  });

  r.post('/admin/messages', async (req, res) => {
    const subject = z.string().trim().min(2, 'Add a subject').max(150);
    const input =
      req.body?.announcement === true
        ? z
            .object({
              announcement: z.literal(true),
              audience: z
                .string()
                .regex(/^(all|role:[a-z0-9_]{2,50})$/, 'Pick who should get this'),
              subject,
              message: body,
            })
            .strict()
            .parse(req.body)
        : z
            .object({
              announcement: z.literal(false).optional(),
              to: z.array(z.string().uuid()).min(1, 'Pick at least one person').max(20),
              subject,
              message: body,
              ticketReference: z.string().trim().toUpperCase().max(20).optional().or(z.literal('')),
            })
            .strict()
            .parse(req.body);
    res.status(201).json(await createThread(db, req, input));
  });

  r.get('/admin/messages/:id', async (req, res) => {
    noStore(res).json(await getThread(db, req, threadId.parse(req.params.id)));
  });

  r.post('/admin/messages/:id/reply', async (req, res) => {
    const { message } = z.object({ message: body }).strict().parse(req.body);
    res.json(await replyThread(db, req, threadId.parse(req.params.id), { message }));
  });

  r.post('/admin/messages/:id/acknowledge', async (req, res) => {
    res.json(await acknowledge(db, req, threadId.parse(req.params.id)));
  });

  return r;
}
