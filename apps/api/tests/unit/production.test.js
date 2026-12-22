import { describe, it, expect } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const secret = (n) => Buffer.alloc(32, n).toString('base64');
const prodEnv = {
  ...process.env,
  NODE_ENV: 'production',
  APP_ENCRYPTION_KEY: secret(1),
  JWT_ACCESS_SECRET: secret(2),
  JWT_REFRESH_SECRET: secret(3),
  COOKIE_SECRET: secret(4),
  CRON_SECRET: secret(5),
  APP_URL: 'https://staging.thenineenergy.com',
  CORS_ORIGINS: 'https://staging.thenineenergy.com',
  DB_PASSWORD: 'not-empty',
  DB_ALLOW_PUBLIC_KEY_RETRIEVAL: 'false',
  LOG_LEVEL: 'silent',
};

describe('production safety', () => {
  it('does not mount dev-only routes and sets Secure cookies', () => {
    const script = `
      import request from 'supertest';
      import { createApp } from './src/app.js';
      const app = createApp({ db: null, webDistDir: '/nonexistent' });
      const outbox = await request(app).get('/api/v1/dev/outbox');
      const csrf = await request(app).get('/api/v1/auth/csrf');
      console.log(JSON.stringify({ outbox: outbox.status, cookie: csrf.headers['set-cookie'][0] }));
    `;
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: apiRoot,
      env: prodEnv,
      encoding: 'utf8',
    });
    const { outbox, cookie } = JSON.parse(out.trim().split('\n').pop());
    expect(outbox).toBe(404);
    expect(cookie).toMatch(/; Secure/);
  });

  it('refuses to start without secrets or with the capture mail driver', () => {
    const run = (env) =>
      spawnSync(
        process.execPath,
        ['--input-type=module', '-e', "await import('./src/config/env.js')"],
        { cwd: apiRoot, env, encoding: 'utf8' },
      );
    const noSecret = run({ ...prodEnv, JWT_ACCESS_SECRET: '' });
    expect(noSecret.status).toBe(1);
    expect(noSecret.stderr).toContain('JWT_ACCESS_SECRET');
    const capture = run({ ...prodEnv, MAIL_DRIVER: 'capture' });
    expect(capture.status).toBe(1);
  });
});
