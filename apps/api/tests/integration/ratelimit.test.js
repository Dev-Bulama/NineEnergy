import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';

const db = createDb();
afterAll(() => db.destroy());

describe('auth rate limits', () => {
  it('throttles repeated login attempts from one IP with 429', async () => {
    const app = createApp({
      db,
      webDistDir: '/nonexistent',
      limits: { login: { windowMs: 60_000, limit: 3 } },
    });
    const codes = [];
    for (let i = 0; i < 5; i++) {
      const r = await request(app)
        .post('/api/v1/auth/login')
        .send({ identifier: 'x@example.com', password: 'nope' });
      codes.push(r.status);
    }
    expect(codes).toEqual([401, 401, 401, 429, 429]);
  });

  it('throttles forgot-password', async () => {
    const app = createApp({
      db,
      webDistDir: '/nonexistent',
      limits: { forgot: { windowMs: 60_000, limit: 1 } },
    });
    expect(
      (await request(app).post('/api/v1/auth/password/forgot').send({ email: 'a@example.com' }))
        .status,
    ).toBe(202);
    const r = await request(app)
      .post('/api/v1/auth/password/forgot')
      .send({ email: 'a@example.com' });
    expect(r.status).toBe(429);
    expect(r.body.error.code).toBe('RATE_LIMITED');
  });
});
