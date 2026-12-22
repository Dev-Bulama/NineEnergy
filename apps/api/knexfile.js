import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from './src/config/env.js';
import { mysqlConnection } from './src/config/db.js';
import { poolConfig, knexLog } from './src/db/pool.js';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Prod seeds only create roles/settings/super-admin; dev seeds add demo data. */
const seedDirs = [path.join(here, 'src/db/seeds/common')];
if (process.env.SEED_SET !== 'prod' && !env.isProd) {
  seedDirs.push(path.join(here, 'src/db/seeds/dev'));
}

export default {
  client: 'mysql2',
  connection: mysqlConnection(),
  pool: poolConfig(),
  log: knexLog,
  migrations: {
    directory: path.join(here, 'src/db/migrations'),
    tableName: 'knex_migrations',
    loadExtensions: ['.js'],
  },
  seeds: { directory: seedDirs, loadExtensions: ['.js'] },
};
