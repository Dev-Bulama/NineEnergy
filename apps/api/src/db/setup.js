import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { logger } from '../lib/logger.js';
import { errTag } from '../lib/dbErrors.js';

const here = path.dirname(fileURLToPath(import.meta.url));
/** Production seed only, whatever NODE_ENV says: never demo data. */
export const PROD_SEEDS = path.join(here, 'seeds/common');

/**
 * Bring the database up to date: run pending migrations, then the production seed (settings,
 * site text, roles, ledger accounts, first Super Admin). Both are safe to repeat: knex records
 * which migrations ran and locks the table so two processes cannot run them at once; the seed
 * only inserts rows that are missing.
 * @param {import('knex').Knex} db
 * @returns {Promise<{ migrations: string[], seeds: number }>}
 */
export async function setupDatabase(db) {
  const [, ran] = await db.migrate.latest();
  const [seeds] = await db.seed.run({ directory: PROD_SEEDS, loadExtensions: ['.js'] });
  return { migrations: ran, seeds: seeds.length };
}

/**
 * setupDatabase with retries, for app start: the server is already listening (pages answer
 * SETUP_INCOMPLETE meanwhile), so a slow or briefly unreachable database never stops the app.
 * Resolves once the database is ready.
 */
export async function setupDatabaseWithRetry(db, { delayMs = 30_000 } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const t0 = Date.now();
      const r = await setupDatabase(db);
      logger.info(
        { ran: r.migrations, seeds: r.seeds, ms: Date.now() - t0 },
        r.migrations.length
          ? `database updated: ${r.migrations.length} migration(s) applied`
          : 'database up to date',
      );
      return r;
    } catch (err) {
      logger.error(
        { err, attempt },
        `database setup failed${errTag(err)}; retrying in ${Math.round(delayMs / 1000)}s`,
      );
      await new Promise((r) => setTimeout(r, delayMs).unref?.());
    }
  }
}
