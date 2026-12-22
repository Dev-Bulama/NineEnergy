import crypto from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { productionProblems } from '../../src/config/env.js';

const secret = () => crypto.randomBytes(32).toString('base64');
const good = () => ({
  APP_ENCRYPTION_KEY: secret(),
  JWT_ACCESS_SECRET: secret(),
  JWT_REFRESH_SECRET: secret(),
  COOKIE_SECRET: secret(),
  CRON_SECRET: secret(),
  APP_URL: 'https://thenineenergy.com',
  CORS_ORIGINS: 'https://thenineenergy.com,https://www.thenineenergy.com',
  DB_PASSWORD: 'x7!long-db-password',
  DB_ALLOW_PUBLIC_KEY_RETRIEVAL: false,
});

describe('production configuration checks', () => {
  it('accepts a sound configuration', () => {
    expect(productionProblems(good())).toEqual([]);
  });

  it('refuses unsafe settings', () => {
    const c = good();
    c.APP_ENCRYPTION_KEY = Buffer.alloc(16).toString('base64') + 'AAAAAAAAAAAAAAAA';
    c.COOKIE_SECRET = c.JWT_ACCESS_SECRET;
    c.APP_URL = 'http://thenineenergy.com';
    c.CORS_ORIGINS = 'https://thenineenergy.com,http://localhost:5173';
    c.DB_PASSWORD = '';
    c.DB_ALLOW_PUBLIC_KEY_RETRIEVAL = true;
    const p = productionProblems(c).join(' | ');
    for (const m of [
      '32 random bytes',
      'different',
      'APP_URL',
      'CORS_ORIGINS',
      'DB_PASSWORD',
      'PUBLIC_KEY',
    ])
      expect(p).toContain(m);
  });

  it('refuses a generated env file whose FILL_ME values were not replaced', () => {
    const c = { ...good(), DB_NAME: 'FILL_ME', UPLOADS_DIR: 'FILL_ME/nine-data/uploads' };
    expect(productionProblems(c).join(' | ')).toContain('replace FILL_ME in: DB_NAME, UPLOADS_DIR');
  });

  it('spots the development keys', () => {
    const c = good();
    c.CRON_SECRET = Buffer.from('nine-dev-only-CRON_SECRET'.padEnd(32, '.')).toString('base64');
    expect(productionProblems(c).join()).toMatch(/development or placeholder/);
  });
});
