/**
 * Boots the API (serving the built SPA) against a freshly migrated TEST database.
 * Used by Playwright's webServer and by the screenshot script.
 */
process.env.NODE_ENV = 'test';
const { default: config } = await import('../apps/api/knexfile.js');
const { createDb } = await import('../apps/api/src/db/knex.js');
const { env } = await import('../apps/api/src/config/env.js');
const knexFactory = (await import('knex')).default;

const { ensureTestDatabase } = await import('../apps/api/src/config/db.js');
await ensureTestDatabase(knexFactory);

const migrator = knexFactory(config);
await migrator.migrate.latest();
await migrator.seed.run();
await migrator.destroy();

const { createApp } = await import('../apps/api/src/app.js');
const db = createDb();
createApp({ db }).listen(env.PORT, '127.0.0.1', () =>
  console.log(`e2e server on http://127.0.0.1:${env.PORT}`),
);
