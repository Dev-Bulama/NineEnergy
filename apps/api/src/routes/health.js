import { Router } from 'express';

/**
 * GET /api/v1/health — liveness + dependency checks (DB now; VTpass and the job
 * queue are added in later stages).
 * @param {{ db: import('knex').Knex }} deps
 */
export function healthRouter({ db }) {
  const r = Router();
  r.get('/health', async (_req, res) => {
    const checks = {};
    const t0 = Date.now();
    try {
      await db.raw('select 1 as ok');
      checks.database = { status: 'up', latencyMs: Date.now() - t0 };
    } catch {
      checks.database = { status: 'down' };
    }
    const ok = Object.values(checks).every((c) => c.status === 'up');
    res.status(ok ? 200 : 503).json({
      status: ok ? 'ok' : 'degraded',
      uptimeSeconds: Math.round(process.uptime()),
      time: new Date().toISOString(),
      checks,
    });
  });
  return r;
}
