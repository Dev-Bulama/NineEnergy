import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(here, '../../../..');
export const API_ROOT = path.resolve(here, '../..');

// Load the repo-root .env (hPanel injects real env vars; .env is for local dev).
dotenv.config({ path: path.join(REPO_ROOT, '.env'), quiet: true });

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
  DB_POOL_MAX: z.coerce.number().int().default(10),
  DB_SSL: z.stringbool().default(false),
  DB_ALLOW_PUBLIC_KEY_RETRIEVAL: z.stringbool().default(false),
  UPLOADS_DIR: z.string().default('./uploads'),
  WEB_DIST_DIR: z.string().optional(),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', z.treeifyError(parsed.error));
  process.exit(1);
}

const e = parsed.data;

/** Frozen, typed runtime configuration. */
export const env = Object.freeze({
  ...e,
  isProd: e.NODE_ENV === 'production',
  isTest: e.NODE_ENV === 'test',
  corsOrigins: e.CORS_ORIGINS.split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  dbName: e.NODE_ENV === 'test' ? e.DB_NAME_TEST : e.DB_NAME,
  webDistDir: e.WEB_DIST_DIR
    ? path.resolve(REPO_ROOT, e.WEB_DIST_DIR)
    : path.join(REPO_ROOT, 'apps/web/dist'),
});
