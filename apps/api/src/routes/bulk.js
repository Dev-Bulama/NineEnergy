import express from 'express';
import { z } from 'zod';
import { requireAuth, requireVerified } from '../middleware/auth.js';
import { sendCsv } from '../lib/csv.js';
import { makeLimiter } from './limits.js';
import {
  previewBulk,
  getBatch,
  listBatches,
  confirmBatch,
  discardBatch,
  cancelBatch,
  batchCsv,
} from '../orders/bulk.js';

/** Bulk purchase for agents and resellers. */
export function bulkRouter({ db, limits }) {
  const r = express.Router();
  const auth = [requireAuth, requireVerified({ db })];
  const noStore = (res) => res.set('Cache-Control', 'no-store');

  r.get('/bulk', ...auth, async (req, res) => {
    noStore(res).json({ items: await listBatches(db, req.user.id) });
  });
  r.post('/bulk/preview', ...auth, async (req, res) => {
    res.status(201).json({ batch: await previewBulk(db, req.user, req.body) });
  });
  r.get('/bulk/:id', ...auth, async (req, res) => {
    noStore(res).json({ batch: await getBatch(db, req.user.id, req.params.id) });
  });
  r.post('/bulk/:id/confirm', ...auth, makeLimiter('purchase', limits), async (req, res) => {
    const { pin } = z
      .object({ pin: z.string().regex(/^\d{4}$/, 'Enter your 4-digit PIN') })
      .parse(req.body || {});
    res.json({ batch: await confirmBatch(db, req.user, req.params.id, pin) });
  });
  r.post('/bulk/:id/cancel', ...auth, async (req, res) => {
    res.json({ batch: await cancelBatch(db, req.user.id, req.params.id) });
  });
  r.delete('/bulk/:id', ...auth, async (req, res) => {
    await discardBatch(db, req.user.id, req.params.id);
    res.json({ ok: true });
  });
  r.get('/bulk/:id/results.csv', ...auth, async (req, res) => {
    const { batch, header, rows } = await batchCsv(db, req.user.id, req.params.id);
    sendCsv(res, `bulk-${batch.category}-${batch.id.slice(0, 8)}.csv`, header, rows);
  });
  return r;
}
