/**
 * Boots the API (serving the built SPA) against a freshly migrated TEST database.
 * Used by Playwright's webServer and by the screenshot scripts.
 *
 * Payments go to an in-process mock Paystack (never the real gateway): its hosted checkout
 * page signs and delivers the webhook back to this server, like the real thing.
 * VTpass goes to an in-process mock that follows the sandbox rules (tests/mocks/vtpass.js);
 * its catalogue is imported on boot, as an admin would after connecting VTpass.
 */
process.env.NODE_ENV = 'test';
const port = Number(process.env.PORT || 4100);
const MOCK_PAYSTACK_PORT = 4199;
process.env.PORT = String(port);
process.env.PAYSTACK_BASE_URL = `http://127.0.0.1:${MOCK_PAYSTACK_PORT}`;
process.env.PAYSTACK_SECRET_KEY = 'sk_test_mock';
process.env.PAYSTACK_PUBLIC_KEY = 'pk_test_mock';
process.env.APP_URL = process.env.APP_URL || `http://127.0.0.1:${port}`;
const MOCK_VTPASS_PORT = 4196;
const { MOCK_KEYS } = await import('../apps/api/tests/mocks/vtpass.js');
process.env.VTPASS_BASE_URL = `http://127.0.0.1:${MOCK_VTPASS_PORT}/api/`;
process.env.VTPASS_API_KEY = MOCK_KEYS.apiKey;
process.env.VTPASS_PUBLIC_KEY = MOCK_KEYS.publicKey;
process.env.VTPASS_SECRET_KEY = MOCK_KEYS.secretKey;
process.env.VTPASS_TIMEOUT_MS = '3000';

const { default: config } = await import('../apps/api/knexfile.js');
const { createDb } = await import('../apps/api/src/db/knex.js');
const { env } = await import('../apps/api/src/config/env.js');
const knexFactory = (await import('knex')).default;
const { startMockPaystack } = await import('../apps/api/tests/mocks/paystack.js');
const { startMockVtpass } = await import('../apps/api/tests/mocks/vtpass.js');

const { ensureTestDatabase } = await import('../apps/api/src/config/db.js');
await ensureTestDatabase(knexFactory);

// Start from a clean schema every boot: the integration suite shares this database.
const migrator = knexFactory(config);
await migrator.migrate.rollback(undefined, true);
await migrator.migrate.latest();
await migrator.seed.run();
await migrator.destroy();

// Google sign-in keys for tests (tests/mocks/google.js signs the matching ID tokens).
const { startMockGoogle } = await import('../apps/api/tests/mocks/google.js');
process.env.GOOGLE_CERTS_URL = (await startMockGoogle()).url;

await startMockPaystack({
  port: MOCK_PAYSTACK_PORT,
  secretKey: 'sk_test_mock',
  webhookUrl: `http://127.0.0.1:${port}/api/v1/webhooks/paystack`,
});

await startMockVtpass({
  port: MOCK_VTPASS_PORT,
  webhookUrl: `http://127.0.0.1:${port}/api/v1/webhooks/vtpass`,
});

const { createApp } = await import('../apps/api/src/app.js');
const db = createDb();
{
  const { previewCatalogue, confirmCatalogueImport } =
    await import('../apps/api/src/catalogue/importer.js');
  const { runId } = await previewCatalogue(db, null);
  await confirmCatalogueImport(db, runId, { activateNew: true, userId: null });
}
if (process.env.E2E_DEMO_PARTNERS === 'true') {
  // Made-up partner logos so the app's welcome screen shows its sliding strip on the emulator.
  const { default: sharp } = await import('sharp');
  const { saveLogo } = await import('../apps/api/src/content/images.js');
  await db('partners').del();
  const demo = [
    ['Demo Power', '#E63946'],
    ['Sample Gas', '#1D7AF3'],
    ['Test Telecom', '#2A9D8F'],
    ['Example Bank', '#6A4C93'],
  ];
  for (const [i, [name, color]] of demo.entries()) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="200"><rect x="20" y="40" width="120" height="120" rx="60" fill="${color}"/><text x="160" y="120" font-family="sans-serif" font-size="44" font-weight="700" fill="#111">${name}</text></svg>`;
    const png = await sharp(Buffer.from(svg)).png().toBuffer();
    await db('partners').insert({
      name,
      logo_path: await saveLogo(png.toString('base64'), 'partners'),
      sort: (i + 1) * 10,
    });
  }
}
createApp({ db }).listen(env.PORT, '127.0.0.1', () =>
  console.log(
    `e2e server on http://127.0.0.1:${env.PORT} (mock Paystack :${MOCK_PAYSTACK_PORT}, mock VTpass :${MOCK_VTPASS_PORT})`,
  ),
);
