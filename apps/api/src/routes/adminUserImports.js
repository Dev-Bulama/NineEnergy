import express from 'express';
import { z } from 'zod';
import { requireStaff, requirePermission } from '../middleware/auth.js';
import { audit } from '../auth/audit.js';
import {
  previewImport,
  getImport,
  listImports,
  confirmImport,
  discardImport,
} from '../admin/userImport.js';

/** Admin › Users › Import: customers from the old app's export. */
export function adminUserImportsRouter({ db }) {
  const r = express.Router();
  const can = [requireStaff({ db }), requirePermission('users.write')];
  const id = (req) => z.coerce.number().int().positive().parse(req.params.id);

  r.get('/admin/users/imports', ...can, async (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ items: await listImports(db) });
  });

  r.post('/admin/users/imports', ...can, async (req, res) => {
    const body = z
      .object({
        filename: z.string().max(200).default('customers.csv'),
        csv: z.string().min(1).max(14_000_000),
      })
      .parse(req.body);
    const run = await previewImport(db, body, req.user.id);
    await audit(db, req, {
      action: 'users.import_preview',
      entityType: 'user_import',
      entityId: run.id,
      after: { filename: run.filename, ...run.summary },
    });
    res.status(201).json(run);
  });

  r.get('/admin/users/imports/:id', ...can, async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await getImport(db, id(req), { sample: 50 }));
  });

  r.post('/admin/users/imports/:id/confirm', ...can, async (req, res) => {
    const { skipInactive } = z.object({ skipInactive: z.boolean().default(false) }).parse(req.body);
    const runId = id(req);
    const { job } = await confirmImport(db, runId, { skipInactive });
    await audit(db, req, {
      action: 'users.import',
      entityType: 'user_import',
      entityId: runId,
      after: { skipInactive },
    });
    // Tests wait for the accounts; the admin page polls instead.
    if (req.get('x-wait') === '1') await job;
    res.status(202).json(await getImport(db, runId));
  });

  r.delete('/admin/users/imports/:id', ...can, async (req, res) => {
    await discardImport(db, id(req));
    await audit(db, req, {
      action: 'users.import_discard',
      entityType: 'user_import',
      entityId: id(req),
    });
    res.json({ ok: true });
  });

  return r;
}
