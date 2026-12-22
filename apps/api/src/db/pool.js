import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

/**
 * Pool settings shared by the app and scripts.
 *
 * Hosted databases (Hostinger's MariaDB included) close idle connections, sometimes with a TCP
 * reset (`read ECONNRESET`). Without a check, the next query that picks up such a connection
 * fails. So every connection is pinged as it leaves the pool (well under 1 ms on the same
 * server) and replaced if it doesn't answer; idle ones are closed early; all are recycled every
 * few minutes.
 */
const PING_TIMEOUT_MS = 3_000;

export function pingConnection(conn) {
  return new Promise((resolve) => {
    if (!conn || conn._fatalError || conn._closing || conn.stream?.destroyed) return resolve(false);
    const timer = setTimeout(() => resolve(false), PING_TIMEOUT_MS);
    try {
      conn.ping((err) => {
        clearTimeout(timer);
        if (err) logger.warn({ err }, 'db: pooled connection was dead; replacing it');
        resolve(!err);
      });
    } catch {
      clearTimeout(timer);
      resolve(false);
    }
  });
}

export const poolConfig = () => ({
  min: 0,
  max: env.DB_POOL_MAX,
  idleTimeoutMillis: env.DB_IDLE_TIMEOUT_MS,
  reapIntervalMillis: 1_000,
  createTimeoutMillis: env.DB_CONNECT_TIMEOUT_MS,
  acquireTimeoutMillis: 15_000,
  maxConnectionLifetimeMillis: 5 * 60_000,
  validate: pingConnection,
});

/** knex's own warnings ("Connection Error: …") go to the structured log, not the console. */
export const knexLog = {
  warn: (msg) => logger.warn({ source: 'knex' }, String(msg).slice(0, 300)),
  error: (msg) => logger.error({ source: 'knex' }, String(msg).slice(0, 300)),
  deprecate: (msg) => logger.debug({ source: 'knex' }, String(msg)),
  debug: () => {},
};
