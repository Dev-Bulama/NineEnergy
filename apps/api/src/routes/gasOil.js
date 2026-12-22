import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { requireAuth, requireStaff, requirePermission } from '../middleware/auth.js';
import { audit } from '../auth/audit.js';
import { HttpError } from '../lib/errors.js';
import { sendCsv } from '../lib/csv.js';
import { env } from '../config/env.js';
import {
  PRODUCTS,
  joinSchema,
  joinWaitlist,
  myWaitlist,
  waitlistSummary,
  waitlistExport,
} from '../orders/waitlist.js';

/** Gas & oil in coming-soon mode: the launch waitlist, and Admin › Gas & oil. */
export function gasOilRouter({ db }) {
  const r = express.Router();
  const ops = [requireStaff({ db }), requirePermission('orders.manage')];

  r.post(
    '/waitlist',
    rateLimit({
      windowMs: 10 * 60_000,
      limit: env.isTest ? 1000 : 10,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: { code: 'RATE_LIMITED', message: 'Too many requests. Try again later.' } },
    }),
    async (req, res) => {
      const input = joinSchema.parse(req.body);
      if (!req.user && !input.email)
        throw new HttpError(422, 'VALIDATION_ERROR', 'Enter your email address.', {
          fields: { email: 'Enter your email address' },
        });
      await joinWaitlist(db, req.user, input);
      res.status(201).json({ ok: true, product: input.product });
    },
  );

  r.get('/waitlist/me', requireAuth, async (req, res) => {
    res.set('Cache-Control', 'no-store').json({ products: await myWaitlist(db, req.user.id) });
  });

  const filters = z.object({
    product: z.enum(PRODUCTS).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(5).max(100).default(25),
  });

  r.get('/admin/gas-oil/waitlist', ...ops, async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await waitlistSummary(db, filters.parse(req.query)));
  });

  r.get('/admin/gas-oil/waitlist.csv', ...ops, async (req, res) => {
    const { product } = filters.parse(req.query);
    const rows = await waitlistExport(db, { product });
    await audit(db, req, {
      action: 'waitlist.export',
      entityType: 'waitlist',
      after: { product: product || 'all', rows: rows.length },
    });
    sendCsv(
      res,
      `gas-oil-waitlist-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Product', 'Name', 'Email', 'Phone', 'Platform', 'Customer ID', 'Joined'],
      rows.map((w) => [
        w.product,
        w.name,
        w.email,
        w.phone,
        w.platform,
        w.customer,
        new Date(w.joinedAt).toISOString(),
      ]),
    );
  });

  return r;
}
