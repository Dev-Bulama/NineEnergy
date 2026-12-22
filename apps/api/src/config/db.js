import { env } from './env.js';

/**
 * mysql2 connection options shared by the app, migrations and test helpers.
 * @param {{ database?: string | null }} [opts] pass `database: null` for a server-level connection
 */
export function mysqlConnection({ database = env.dbName } = {}) {
  return {
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    ...(database ? { database } : {}),
    charset: 'utf8mb4',
    timezone: 'Z',
    supportBigNumbers: true,
    bigNumberStrings: true,
    jsonStrings: true, // return JSON columns as text, like MariaDB; parse once in lib/json.js
    // TCP keep-alive stops idle connections being dropped silently by the network, and a dead
    // server fails fast instead of hanging a request.
    enableKeepAlive: true,
    keepAliveInitialDelay: 10_000,
    connectTimeout: env.DB_CONNECT_TIMEOUT_MS,
    // MySQL 8 caching_sha2_password over non-TLS needs the server key. Only enable
    // for local/CI loopback databases; use DB_SSL for remote servers.
    ...(env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL ? { allowPublicKeyRetrieval: true } : {}),
    ...(env.DB_SSL ? { ssl: { rejectUnauthorized: true } } : {}),
  };
}

/** Create the test database if it does not exist (integration + e2e). */
export async function ensureTestDatabase(knexFactory) {
  const admin = knexFactory({ client: 'mysql2', connection: mysqlConnection({ database: null }) });
  await admin.raw(
    `CREATE DATABASE IF NOT EXISTS \`${env.DB_NAME_TEST}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
  );
  await admin.destroy();
}
