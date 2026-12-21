/**
 * Boots the API (serving the built SPA) against a freshly migrated TEST database.
 * Used by Playwright's webServer and by the screenshot scripts.
 *
 * Payments go to an in-process mock Paystack (never the real gateway): its hosted checkout
 * page signs and delivers the webhook back to this server, like the real thing.
 */
process.env.NODE_ENV = 'test';
const port = Number(process.env.PORT || 4100);
const MOCK_PAYSTACK_PORT = 4199;
process.env.PORT = String(port);
process.env.PAYSTACK_BASE_URL = `http://127.0.0.1:${MOCK_PAYSTACK_PORT}`;
process.env.PAYSTACK_SECRET_KEY = 'sk_test_mock';
process.env.PAYSTACK_PUBLIC_KEY = 'pk_test_mock';
process.env.APP_URL = process.env.APP_URL || `http://127.0.0.1:${port}`;

const { default: config } = await import('../apps/api/knexfile.js');
const { createDb } = await import('../apps/api/src/db/knex.js');
const { env } = await import('../apps/api/src/config/env.js');
const knexFactory = (await import('knex')).default;
const { startMockPaystack } = await import('../apps/api/tests/mocks/paystack.js');

const { ensureTestDatabase } = await import('../apps/api/src/config/db.js');
await ensureTestDatabase(knexFactory);

const migrator = knexFactory(config);
await migrator.migrate.latest();
await migrator.seed.run();
await migrator.destroy();

await startMockPaystack({
  port: MOCK_PAYSTACK_PORT,
  secretKey: 'sk_test_mock',
  webhookUrl: `http://127.0.0.1:${port}/api/v1/webhooks/paystack`,
});

const { createApp } = await import('../apps/api/src/app.js');
const db = createDb();
createApp({ db }).listen(env.PORT, '127.0.0.1', () =>
  console.log(
    `e2e server on http://127.0.0.1:${env.PORT} (mock Paystack on :${MOCK_PAYSTACK_PORT})`,
  ),
);
