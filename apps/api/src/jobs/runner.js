import { logger } from '../lib/logger.js';

/**
 * Run a job once across all app processes (MySQL GET_LOCK), recording it in job_runs.
 * Returns { skipped: true } if another process is already running it.
 */
export async function runJob(db, name, fn, trigger = 'schedule') {
  const lockName = `nine:job:${name}`;
  const conn = await db.client.acquireConnection();
  try {
    const [[{ ok }]] = await conn.promise().query('SELECT GET_LOCK(?, 0) AS ok', [lockName]);
    if (Number(ok) !== 1) return { skipped: true };
    const [id] = await db('job_runs').insert({ job: name, trigger, status: 'running' });
    try {
      const result = await fn(db);
      await db('job_runs')
        .where({ id })
        .update({
          status: 'completed',
          result: JSON.stringify(result ?? null).slice(0, 10_000),
          finished_at: new Date(),
        });
      return result;
    } catch (err) {
      await db('job_runs')
        .where({ id })
        .update({
          status: 'failed',
          error: String(err.message).slice(0, 255),
          finished_at: new Date(),
        });
      throw err;
    } finally {
      await conn.promise().query('SELECT RELEASE_LOCK(?)', [lockName]);
    }
  } finally {
    db.client.releaseConnection(conn);
  }
}

export async function lastRun(db, name) {
  return db('job_runs').where({ job: name, status: 'completed' }).orderBy('id', 'desc').first();
}

export function logJobError(name, err) {
  if (err?.code === 'PROVIDER_UNAVAILABLE') return; // VTpass not configured yet: nothing to do
  logger.warn({ job: name, err }, `job ${name} failed${err?.code ? ` [${err.code}]` : ''}`);
}
