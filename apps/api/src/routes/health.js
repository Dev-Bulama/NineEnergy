import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import { getIntegrationCached } from '../integrations/store.js';

/**
 * GET /api/v1/health: for uptime monitors and hPanel. Never calls VTpass itself; it reads what
 * the background jobs last saw, so a monitor polling every minute costs nothing upstream.
 *  - database: a live query (the only check that makes the app "down": 503)
 *  - vtpass: "not_connected" until an admin enables it, then from the last balance checks (up
 *    within the hour, down if the last three failed)
 *  - jobs: when the scheduler (or hPanel cron) last ran anything, and orders awaiting a requery
 * Details stay coarse: no balances, errors or hostnames.
 * @param {{ db: import('knex').Knex }} deps
 */
const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '../db/migrations');
let expected;
const expectedMigrations = () =>
  (expected ??= fs.readdirSync(MIGRATIONS_DIR).filter((f) => /\.(c|m)?js$/.test(f)).length);

export function healthRouter({ db }) {
  const r = Router();
  r.get('/health', async (_req, res) => {
    const checks = {};
    const t0 = Date.now();
    try {
      await db.raw('select 1 as ok');
      checks.database = { status: 'up', latencyMs: Date.now() - t0 };
      // Reachable but not set up (npm run migrate not run, or DB_NAME is another database).
      try {
        const [[{ n }]] = await db.raw('select count(*) as n from knex_migrations');
        const pending = expectedMigrations() - Number(n);
        if (pending > 0) checks.database = { status: 'down', error: 'MIGRATIONS_PENDING', pending };
      } catch (err) {
        checks.database = {
          status: 'down',
          error: err?.code === 'ER_NO_SUCH_TABLE' ? 'NOT_MIGRATED' : err?.code || 'error',
        };
      }
    } catch (err) {
      checks.database = { status: 'down', error: err?.code || err?.name || 'error' };
    }
    if (checks.database.status === 'up') {
      try {
        const runs = await db('job_runs')
          .where({ job: 'vtpass-balance' })
          .orderBy('id', 'desc')
          .limit(3)
          .select('status', 'started_at');
        const fresh = (r0) => Date.now() - new Date(r0.started_at).getTime() < 60 * 60_000;
        const cfg = await getIntegrationCached(db, 'vtpass');
        checks.vtpass = {
          status:
            !cfg.enabled || !cfg.secrets?.apiKey
              ? 'not_connected'
              : !runs.length
                ? 'unknown'
                : runs[0].status === 'completed' && fresh(runs[0])
                  ? 'up'
                  : runs.every((x) => x.status === 'failed')
                    ? 'down'
                    : 'unknown',
        };
        const last = await db('job_runs').max({ at: 'started_at' }).first();
        const [{ n }] = await db('transactions').where({ status: 'pending' }).count({ n: '*' });
        const lastAt = last?.at ? new Date(last.at) : null;
        checks.jobs = {
          status: lastAt && Date.now() - lastAt.getTime() < 10 * 60_000 ? 'up' : 'stale',
          lastRunAt: lastAt?.toISOString() ?? null,
          awaitingRequery: Number(n),
        };
      } catch {
        checks.jobs = { status: 'unknown' };
      }
    }
    const ok = checks.database.status === 'up';
    res
      .status(ok ? 200 : 503)
      .set('Cache-Control', 'no-store')
      .json({
        status: ok
          ? Object.values(checks).every((c) => ['up', 'not_connected'].includes(c.status))
            ? 'ok'
            : 'degraded'
          : 'down',
        uptimeSeconds: Math.round(process.uptime()),
        time: new Date().toISOString(),
        checks,
      });
  });
  return r;
}
