import express from 'express';
import { env } from '../config/env.js';
import { safeEqual } from '../lib/crypto.js';
import { HttpError } from '../lib/errors.js';
import { JOBS } from '../jobs/index.js';
import { runJob } from '../jobs/runner.js';

export { JOBS };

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
    const result = await runJob(db, req.params.job, job, 'cron');
    res.json({ job: req.params.job, ms: Date.now() - started, result });
  });
  return r;
}
