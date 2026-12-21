/**
 * Creates the test database (if missing) and migrates it FRESH for every run. On teardown,
 * fails the run if an admin write route was never exercised (each such request is also
 * checked for an audit-log entry; see setup.js).
 */
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import knexFactory from 'knex';
import { COVERAGE_FILE } from './auditCoverageFile.js';

export default async function setup() {
  process.env.NODE_ENV = 'test';
  const config = (await import('../../knexfile.js')).default;

  const { ensureTestDatabase } = await import('../../src/config/db.js');
  await ensureTestDatabase(knexFactory);

  const db = knexFactory(config);
  await db.migrate.rollback(undefined, true);
  await db.migrate.latest();
  await db.seed.run();
  await db.destroy();
  rmSync(COVERAGE_FILE, { force: true });

  return async function teardown() {
    // Only judge full runs: a single file can't be expected to touch every route.
    if (process.env.AUDIT_COVERAGE === 'off' || !existsSync(COVERAGE_FILE)) return;
    const lines = readFileSync(COVERAGE_FILE, 'utf8').split('\n').filter(Boolean);
    const filesRun = new Set(lines.filter((l) => l.startsWith('# ')));
    const allFiles = readdirSync(new URL('.', import.meta.url)).filter((f) =>
      f.endsWith('.test.js'),
    );
    if (filesRun.size < allFiles.length) return;
    const seen = new Set(lines);
    const { adminWriteRoutes } = await import('./helpers/routes.js');
    const missing = (await adminWriteRoutes()).filter((r) => !seen.has(r));
    if (missing.length && process.env.AUDIT_COVERAGE !== 'report')
      throw new Error(
        `Admin write routes no integration test exercises (each must be, to prove it is audited):\n  ${missing.join('\n  ')}`,
      );
    if (missing.length) console.warn(`Unexercised admin write routes:\n  ${missing.join('\n  ')}`);
  };
}
