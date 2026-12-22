import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { saveIntegration } from '../../src/integrations/store.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });

afterAll(() => db.destroy());

describe('GET /api/v1/health', () => {
  it('reports ok with a live database', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.checks.database.status).toBe('up');
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('reports VTpass and the job queue from what the jobs last saw', async () => {
    await db('job_runs').del();
    let res = await request(app).get('/api/v1/health');
    expect(res.body.checks.vtpass.status).toBe('unknown');
    expect(res.body.checks.jobs.status).toBe('stale');
    expect(res.body.status).toBe('degraded'); // still 200: the app itself is up
    expect(res.status).toBe(200);

    await db('job_runs').insert({
      job: 'vtpass-balance',
      trigger: 'schedule',
      status: 'completed',
    });
    res = await request(app).get('/api/v1/health');
    expect(res.body.checks.vtpass.status).toBe('up');
    expect(res.body.checks.jobs).toMatchObject({ status: 'up' });
    expect(typeof res.body.checks.jobs.awaitingRequery).toBe('number');
    expect(res.body.status).toBe('ok');

    await db('job_runs').insert(
      [1, 2, 3].map(() => ({
        job: 'vtpass-balance',
        trigger: 'schedule',
        status: 'failed',
        error: 'timeout',
      })),
    );
    res = await request(app).get('/api/v1/health');
    expect(res.body.checks.vtpass.status).toBe('down');
    expect(JSON.stringify(res.body)).not.toContain('timeout'); // no internals
  });

  it('says VTpass is not connected until an admin enables it', async () => {
    const before = await db('integrations').where({ provider: 'vtpass' }).first();
    await saveIntegration(db, 'vtpass', { enabled: false, mode: 'test' }, null);
    try {
      const res = await request(app).get('/api/v1/health');
      expect(res.body.checks.vtpass.status).toBe('not_connected');
    } finally {
      await db('integrations').where({ provider: 'vtpass' }).del();
      if (before) await db('integrations').insert(before);
    }
  });

  it('sets security headers', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('reports degraded when the database is unreachable', async () => {
    const bad = createDb({
      connection: { host: '127.0.0.1', port: 1, user: 'x', password: 'x', connectTimeout: 500 },
    });
    const res = await request(createApp({ db: bad, webDistDir: '/nonexistent' })).get(
      '/api/v1/health',
    );
    expect(res.status).toBe(503);
    expect(res.body.checks.database.status).toBe('down');
    await bad.destroy();
  });
});

describe('migrations + seeds', () => {
  it('created base tables and default settings', async () => {
    const row = await db('settings').where({ key: 'site.name' }).first();
    expect(row).toBeTruthy();
    expect(await db.schema.hasTable('jobs')).toBe(true);
  });
});

describe('errors', () => {
  it('returns JSON 404 for unknown API routes with request id', async () => {
    const res = await request(app).get('/api/v1/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
  });

  it('returns 400 for malformed JSON', async () => {
    const res = await request(app)
      .post('/api/v1/health')
      .set('content-type', 'application/json')
      .send('{bad');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_JSON');
  });
});
