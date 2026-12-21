import express from 'express';
import { listOutbox, clearOutbox } from '../messaging/outbox.js';

/**
 * Development/test-only helpers. Mounted only when NODE_ENV !== 'production' (see app.js);
 * the production test suite asserts it's absent.
 */
export function devRouter() {
  const r = express.Router();
  r.get('/dev/outbox', (req, res) => {
    res
      .set('Cache-Control', 'no-store')
      .json({ items: listOutbox({ to: req.query.to, channel: req.query.channel }) });
  });
  r.delete('/dev/outbox', (_req, res) => {
    clearOutbox();
    res.status(204).end();
  });
  return r;
}
