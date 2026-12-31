import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { getSetting, setSetting } from '../../src/services/settings.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { staff } = fixtures(db, app);
let saved;
let admin;

beforeAll(async () => {
  saved = await getSetting(db, 'app.server');
  admin = await staff(['super_admin']);
});
afterAll(async () => {
  await setSetting(db, 'app.server', saved);
  await db.destroy();
});

const boot = async () => (await request(app).get(`${A}/bootstrap`)).body.appServer;
const put = (value) => admin.c.put(`${A}/admin/settings/app.server`, { value });

describe('mobile app server (admin › settings › platform)', () => {
  it('by default the apps stay on this server', async () => {
    await setSetting(db, 'app.server', { liveUrl: '', testUrl: '', useTest: false });
    expect(await boot()).toEqual({ url: null });
  });

  it('sends the apps to the live URL, or the test URL when switched over', async () => {
    const ok = await put({
      liveUrl: 'https://thenineenergy.com/',
      testUrl: 'https://test.thenineenergy.com',
      useTest: false,
    });
    expect(ok.status).toBe(200);
    expect(ok.body.value.liveUrl).toBe('https://thenineenergy.com'); // trailing slash dropped
    expect(await boot()).toEqual({ url: 'https://thenineenergy.com' });

    await put({ liveUrl: '', testUrl: 'https://test.thenineenergy.com', useTest: true });
    expect(await boot()).toEqual({ url: 'https://test.thenineenergy.com' });
  });

  it('refuses addresses the apps could not use', async () => {
    for (const value of [
      { liveUrl: 'http://thenineenergy.com', testUrl: '', useTest: false },
      { liveUrl: 'https://thenineenergy.com/api/v1', testUrl: '', useTest: false },
      { liveUrl: 'thenineenergy', testUrl: '', useTest: false },
      { liveUrl: '', testUrl: '', useTest: true },
    ]) {
      const res = await put(value);
      expect(res.status, JSON.stringify(value)).toBe(422);
    }
    expect(
      (await put({ liveUrl: '', testUrl: '', useTest: true })).body.error.details.fields,
    ).toMatchObject({ testUrl: 'Enter the test server URL first' });
  });
});
