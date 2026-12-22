import express from 'express';
import { z } from 'zod';
import { SCRIPT_FREE_PAGES } from '@nine/shared/scripts';
import { requireStaff, requirePermission } from '../middleware/auth.js';
import { getSetting } from '../services/settings.js';
import {
  listScripts,
  createScript,
  updateScript,
  setScriptEnabled,
  allowAddress,
  deleteScript,
  scriptInput,
  chatSettingsInput,
  setChatUrl,
  chatUrlFrom,
  recentReports,
  clearReports,
  MAX_SCRIPTS,
} from '../content/scripts.js';

const ID = /^[0-9a-f-]{36}$/;

/** Admin › Settings › Chatbot & scripts. Super Admin only (scripts.manage). */
export function adminScriptsRouter({ db }) {
  const r = express.Router();
  r.use('/admin/scripts', requireStaff({ db }), requirePermission('scripts.manage'));
  r.use('/admin/csp-reports', requireStaff({ db }), requirePermission('scripts.manage'));
  r.param('id', (req, _res, next, id) => (ID.test(id) ? next() : next('route')));

  r.get('/admin/scripts', async (_req, res) => {
    const [items, chat, reports] = await Promise.all([
      listScripts(db),
      getSetting(db, 'chat'),
      recentReports(db),
    ]);
    res.set('Cache-Control', 'no-store').json({
      items,
      maxScripts: MAX_SCRIPTS,
      chat: { url: chat?.url || null, hosted: Boolean(chat?.hosted), appUrl: chatUrlFrom(chat) },
      scriptFreePages: SCRIPT_FREE_PAGES,
      reports,
    });
  });

  r.post('/admin/scripts', async (req, res) => {
    res.status(201).json(await createScript(db, req, scriptInput.parse(req.body)));
  });

  r.put('/admin/scripts/chat', async (req, res) => {
    res.json(await setChatUrl(db, req, chatSettingsInput.parse(req.body).url));
  });

  r.put('/admin/scripts/:id', async (req, res) => {
    res.json(await updateScript(db, req, req.params.id, scriptInput.parse(req.body)));
  });

  r.post('/admin/scripts/:id/allow', async (req, res) => {
    const { address } = z
      .object({ address: z.string().max(200) })
      .strict()
      .parse(req.body);
    res.json(await allowAddress(db, req, req.params.id, address));
  });

  r.post('/admin/scripts/:id/enabled', async (req, res) => {
    const { enabled } = z.object({ enabled: z.boolean() }).strict().parse(req.body);
    res.json(await setScriptEnabled(db, req, req.params.id, enabled));
  });

  r.delete('/admin/scripts/:id', async (req, res) => {
    await deleteScript(db, req, req.params.id);
    res.status(204).end();
  });

  r.delete('/admin/csp-reports', async (req, res) => {
    await clearReports(db, req);
    res.status(204).end();
  });

  return r;
}
