import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(here, '../../../..');
export const API_ROOT = path.resolve(here, '../..');

// Environment files, first match wins for each key; real environment variables (the hPanel
// panel) always win over files:
//  1. NINE_ENV_FILE, if set
//  2. <repo>/.env (local development)
//  3. ~/nine-data/.env: on hPanel, outside the app folder, so it survives redeploys and is
//     read by SSH commands (migrate, seed:prod, preflight) as well as the running app.
export const ENV_FILES = [
  process.env.NINE_ENV_FILE,
  path.join(REPO_ROOT, '.env'),
  process.env.NODE_ENV === 'test' ? null : path.join(os.homedir(), 'nine-data', '.env'),
].filter((f) => f && fs.existsSync(f));
for (const f of ENV_FILES) dotenv.config({ path: f, quiet: true });

/** `KEY=` in a .env file means "not set". */
const blankAsUndefined = (t) => z.preprocess((v) => (v === '' ? undefined : v), t);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  APP_URL: z.string().default('http://localhost:5173'),
  LOG_LEVEL: z.string().default('info'),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  DB_HOST: z.string().default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().default(3306),
  DB_USER: z.string().default('root'),
  DB_PASSWORD: z.string().default(''),
  DB_NAME: z.string().default('nine_dev'),
  DB_NAME_TEST: z.string().default('nine_test'),
  DB_POOL_MAX: z.coerce.number().int().default(5),
  DB_SSL: z.stringbool().default(false),
  // Idle pooled connections are closed after this long. Keep it below the database's
  // wait_timeout and any firewall idle limit (hosts often drop idle connections quietly).
  DB_IDLE_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  DB_CONNECT_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  DB_ALLOW_PUBLIC_KEY_RETRIEVAL: z.stringbool().default(false),
  UPLOADS_DIR: z.string().default('./uploads'),
  MEDIA_DIR: z.string().optional(), // read by catalogue/importer.js; documented in .env.example
  WEB_DIST_DIR: z.string().optional(),
  // Reverse-proxy hops in front of the app, so rate limits see the visitor's real IP.
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(1),
  API_URL: z.string().default('http://localhost:4000'),
  // Secrets: required in production; non-production falls back to fixed dev keys (below).
  APP_ENCRYPTION_KEY: z.string().optional(),
  JWT_ACCESS_SECRET: z.string().optional(),
  JWT_REFRESH_SECRET: z.string().optional(),
  COOKIE_SECRET: z.string().optional(),
  CRON_SECRET: z.string().optional(),
  VTPASS_ENV: z.enum(['sandbox', 'live']).default('sandbox'),
  VTPASS_BASE_URL: blankAsUndefined(z.string().url().optional()),
  VTPASS_API_KEY: blankAsUndefined(z.string().optional()),
  VTPASS_PUBLIC_KEY: blankAsUndefined(z.string().optional()),
  VTPASS_SECRET_KEY: blankAsUndefined(z.string().optional()),
  // On start, bring the database up to date (migrations) and add missing base rows (production
  // seed: settings, roles, first Super Admin). Safe to repeat; never deletes or overwrites data.
  AUTO_MIGRATE: z.enum(['on', 'off']).default('on'),
  SCHEDULER: z.enum(['on', 'off']).default('on'), // in-process jobs; turn off if hPanel cron drives them
  VTPASS_TIMEOUT_MS: z.coerce.number().int().positive().default(45_000),
  // Messaging. MAIL_DRIVER/SMS_DRIVER: smtp|termii in production; `capture` keeps messages in
  // memory for dev/test (exposed at /api/v1/dev/outbox, never in production).
  MAIL_DRIVER: blankAsUndefined(z.enum(['smtp', 'capture', 'log']).optional()),
  SMS_DRIVER: blankAsUndefined(z.enum(['termii', 'capture', 'log']).optional()),
  SMTP_HOST: z.string().default(''),
  SMTP_PORT: z.coerce.number().int().default(465),
  SMTP_USER: z.string().default(''),
  SMTP_PASSWORD: z.string().default(''),
  SMTP_FROM: z.string().default('The Nine Energy <no-reply@thenineenergy.com>'),
  TERMII_API_KEY: z.string().default(''),
  TERMII_SENDER_ID: z.string().default(''),
  TERMII_BASE_URL: z.string().default('https://api.ng.termii.com'),
  TURNSTILE_SITE_KEY: z.string().default(''),
  TURNSTILE_SECRET_KEY: z.string().default(''),
  SUPERADMIN_EMAIL: z.string().default(''),
  SUPERADMIN_PASSWORD: z.string().default(''),
  SUPERADMIN_PHONE: z.string().default(''),
  // Push to the apps: `live` sends through Firebase (Android) / Apple (iOS) when they are set up
  // in Admin › Integrations; `capture` and `log` are for development and tests.
  PUSH_DRIVER: blankAsUndefined(z.enum(['live', 'capture', 'log']).optional()),
  // Universal / app links: the Android signing-key SHA-256 fingerprint(s), comma-separated, and
  // the Apple team ID. Empty: /.well-known files are not served.
  ANDROID_CERT_SHA256: z.string().default(''),
  IOS_TEAM_ID: z.string().default(''),
  // Payments: bootstrap values; keys saved in Admin → Integrations take precedence.
  PAYSTACK_SECRET_KEY: z.string().default(''),
  PAYSTACK_PUBLIC_KEY: z.string().default(''),
  PAYSTACK_BASE_URL: z.string().default('https://api.paystack.co'),
});

/**
 * Stop on a configuration problem. Scripts (migrate, seed, preflight) exit; the web server sets
 * `globalThis.__NINE_SOFT_CONFIG__` so it can keep answering with a "being set up" page instead
 * of crash-looping, which hPanel would show as a bare 503.
 */
export class ConfigError extends Error {
  name = 'ConfigError';
}
function fail(message) {
  console.error(message);
  if (globalThis.__NINE_SOFT_CONFIG__) throw new ConfigError(message);
  process.exit(1);
}

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  fail(`Invalid environment configuration: ${JSON.stringify(z.treeifyError(parsed.error))}`);
}

const e = parsed.data;

/** Checks that stop a production start with a misconfiguration that would be unsafe. */
export function productionProblems(c) {
  const out = [];
  const key = Buffer.from(c.APP_ENCRYPTION_KEY || '', 'base64');
  if (c.APP_ENCRYPTION_KEY && key.length !== 32)
    out.push('APP_ENCRYPTION_KEY must be 32 random bytes, base64 encoded');
  const secrets = SECRET_KEYS.map((k) => c[k]).filter(Boolean);
  if (new Set(secrets).size !== secrets.length) out.push('each secret must be different');
  if (
    secrets.some((v) =>
      /nine-dev-only|changeme|example/i.test(Buffer.from(v, 'base64').toString() + v),
    )
  )
    out.push('a secret is a development or placeholder value');
  if (!/^https:\/\//.test(c.APP_URL)) out.push('APP_URL must start with https://');
  const origins = c.CORS_ORIGINS.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (origins.some((o) => !/^https:\/\//.test(o) || /localhost|127\.0\.0\.1/.test(o)))
    out.push('CORS_ORIGINS must list only https:// production origins');
  if (!c.DB_PASSWORD) out.push('DB_PASSWORD is empty');
  if (c.DB_ALLOW_PUBLIC_KEY_RETRIEVAL) out.push('DB_ALLOW_PUBLIC_KEY_RETRIEVAL must be false');
  const unfilled = Object.keys(schema.shape).filter((k) => String(c[k] ?? '').includes('FILL_ME'));
  if (unfilled.length) out.push(`replace FILL_ME in: ${unfilled.join(', ')}`);
  return out;
}

const SECRET_KEYS = [
  'APP_ENCRYPTION_KEY',
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET',
  'COOKIE_SECRET',
  'CRON_SECRET',
];
if (e.NODE_ENV === 'production') {
  const missing = SECRET_KEYS.filter((k) => !e[k] || e[k].length < 32);
  if (missing.length) {
    fail(`Missing or too-short secrets in production: ${missing.join(', ')}`);
  }
  const problems = productionProblems(e);
  if (problems.length) {
    fail(`Production configuration problems:\n - ${problems.join('\n - ')}`);
  }
  if (e.MAIL_DRIVER === 'capture' || e.SMS_DRIVER === 'capture' || e.PUSH_DRIVER === 'capture') {
    fail('MAIL_DRIVER/SMS_DRIVER/PUSH_DRIVER=capture is for development and tests only.');
  }
} else {
  // Fixed, public dev-only keys so local dev and tests work without setup. Never used in prod.
  for (const k of SECRET_KEYS) {
    if (!e[k]) e[k] = Buffer.from(`nine-dev-only-${k}`.padEnd(32, '.')).toString('base64');
  }
}

/** Frozen, typed runtime configuration. */
export const env = Object.freeze({
  ...e,
  isProd: e.NODE_ENV === 'production',
  isTest: e.NODE_ENV === 'test',
  corsOrigins: e.CORS_ORIGINS.split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  mailDriver: e.MAIL_DRIVER || (e.NODE_ENV === 'production' ? 'smtp' : 'capture'),
  smsDriver: e.SMS_DRIVER || (e.NODE_ENV === 'production' ? 'termii' : 'capture'),
  dbName: e.NODE_ENV === 'test' ? e.DB_NAME_TEST : e.DB_NAME,
  webDistDir: e.WEB_DIST_DIR
    ? path.resolve(REPO_ROOT, e.WEB_DIST_DIR)
    : path.join(REPO_ROOT, 'apps/web/dist'),
});
