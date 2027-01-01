import { describe, it, expect, afterAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { JOBS } from '../../src/jobs/index.js';
import { deliverOrQueue } from '../../src/auth/emailResends.js';
import { browser, lastCode, lastMessage, clearOutbox } from './helpers/client.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { customer } = fixtures(db, app);

afterAll(async () => {
  await db.destroy();
});

const waiting = (userId) => db('email_resends').where({ user_id: userId }).select('purpose');
const flush = () => new Promise((r) => setTimeout(r, 30));

describe('emails that could not be sent wait until email works', () => {
  it('a failed send is remembered, then goes out with a fresh, longer code', async () => {
    const u = await customer({ balance: 0 });
    await db('users').where({ id: u.id }).update({ email_verified_at: null });
    deliverOrQueue(db, u.id, 'verify_email', Promise.reject(new Error('ECONNREFUSED')));
    await flush();
    expect(await waiting(u.id)).toEqual([{ purpose: 'verify_email' }]);
    // A code asked for seconds ago doesn't block the late one.
    await u.c.post(`${A}/auth/verify/email/send`);

    clearOutbox();
    const result = await JOBS['email-resends'](db);
    expect(result.sent).toBeGreaterThanOrEqual(1);
    expect(await waiting(u.id)).toEqual([]);
    const msg = lastMessage(u.email, 'verify_email');
    expect(msg.text).toContain('sorry this is late');
    expect(msg.text).toContain('24 hours');
    const res = await u.c.post(`${A}/auth/verify/email`, {
      code: lastCode(u.email, 'verify_email'),
    });
    expect(res.status).toBe(200);
  });

  it('drops emails that are no longer needed', async () => {
    const u = await customer({ balance: 0 }); // already verified
    await db('email_resends').insert({ user_id: u.id, purpose: 'verify_email' });
    clearOutbox();
    await JOBS['email-resends'](db);
    expect(await waiting(u.id)).toEqual([]);
    expect(lastMessage(u.email, 'verify_email')).toBeUndefined();
  });

  it('imported customers get a link that opens straight at the code box', async () => {
    const u = await customer({ balance: 0 });
    await db('users').where({ id: u.id }).update({ claim_required: true });
    await db('email_resends').insert({ user_id: u.id, purpose: 'claim_account' });
    clearOutbox();
    await JOBS['email-resends'](db);
    const msg = lastMessage(u.email, 'claim_account');
    expect(msg.text).toContain(`welcome-back?email=${encodeURIComponent(u.email)}&code=sent`);
    const code = lastCode(u.email, 'claim_account');

    // "I already have a code" shows the code step without sending (and voiding) another one.
    const c = browser(app);
    clearOutbox();
    let res = await c.post(`${A}/auth/claim/start`, { identifier: u.email, haveCode: true });
    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({ needsPhone: false });
    expect(lastMessage(u.email, 'claim_account')).toBeUndefined();
    res = await c.post(`${A}/auth/claim/confirm`, {
      identifier: u.email,
      code,
      password: 'NewPassw0rd',
      acceptTerms: true,
    });
    expect(res.status).toBe(200);
  });
});
