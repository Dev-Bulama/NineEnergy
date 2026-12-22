/**
 * Production seed: settings, site text, roles, system ledger accounts and the first Super Admin
 * (from SUPERADMIN_*). Never demo data. Uses only runtime dependencies, so it works on a server
 * installed without dev packages.   npm run seed:prod
 */
import knexLib from 'knex';

process.env.SEED_SET = 'prod';
const { default: config } = await import('../knexfile.js');
const db = knexLib(config);
try {
  const [files] = await db.seed.run();
  console.log(`Ran ${files.length} seed files`);
} finally {
  await db.destroy();
}
