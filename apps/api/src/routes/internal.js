import express from 'express';
import { env } from '../config/env.js';
import { safeEqual } from '../lib/crypto.js';
import { HttpError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { checkLedgerIntegrity } from '../wallet/ledger.js';
import { reconcilePendingFundings } from '../wallet/funding.js';
import { audit } from '../auth/audit.js';

/** Jobs that hPanel Cron Jobs (or the in-process scheduler) can trigger. */
export const JOBS = {
  'ledger-integrity': async (db) => {
    const result = await checkLedgerIntegrity(db);
    if (!result.ok) {
      logger.error({ result }, 'LEDGER INTEGRITY CHECK FAILED');
      await audit(db, null, {
        actorId: null,
        action: 'ledger.integrity_failed',
        entityType: 'ledger',
        after: result,
      });
    }
    return result;
  },
  'reconcile-fundings': (db) => reconcilePendingFundings(db),
};

/**
 * POST /internal/cron/:job with header `X-Cron-Secret: $CRON_SECRET`.
 * hPanel cron example: curl -fsS -X POST -H "X-Cron-Secret: …" https://site/internal/cron/reconcile-fundings
 */
export function internalRouter({ db }) {
  const r = express.Router();
  r.post('/internal/cron/:job', async (req, res) => {
    if (!env.CRON_SECRET || !safeEqual(req.get('x-cron-secret') || '', env.CRON_SECRET)) {
      throw new HttpError(401, 'UNAUTHORIZED', 'Bad cron secret.');
    }
    const job = JOBS[req.params.job];
    if (!job) throw new HttpError(404, 'NOT_FOUND', 'Unknown job.');
    const started = Date.now();
    const result = await job(db);
    res.json({ job: req.params.job, ms: Date.now() - started, result });
  });
  return r;
}
