/**
 * Creates the test database (if missing) and migrates it FRESH for every run.
 */
import knexFactory from 'knex';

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
}
