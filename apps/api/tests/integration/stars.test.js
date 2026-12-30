import crypto from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { getSetting, setSetting } from '../../src/services/settings.js';
import { awardStar, starColours } from '../../src/stars/index.js';
import { fixtures, A } from './helpers/fixtures.js';
import { APPLE_NOT_SPONSOR } from '../../src/content/legal.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { customer, staff, lastAudit } = fixtures(db, app);
let saved;
let admin;

const ON = {
  enabled: true,
  minFunding: 100_000,
  termsUrl: 'https://example.com/gold-stars-terms',
  permitNumber: 'TEST-123',
};

beforeAll(async () => {
  saved = await getSetting(db, 'goldStars');
  admin = await staff(['admin']);
  // Leftover open draws (from other runs) would take this test's entries.
  await db('star_draws').where({ status: 'open' }).update({ status: 'drawn' });
});
afterAll(async () => {
  await setSetting(db, 'goldStars', saved);
  await db.destroy();
});

/** A successful wallet funding row, as the gateway webhook leaves it. */
async function funded(userId, amount = 100_000) {
  const wallet = await db('wallets').where({ user_id: userId }).first('id');
  const [id] = await db('wallet_fundings').insert({
    reference: `NE-STAR-${crypto.randomUUID().slice(0, 18)}`,
    user_id: userId,
    wallet_id: wallet.id,
    amount,
    gross: amount,
    status: 'successful',
  });
  return awardStar(db, await db('wallet_fundings').where({ id }).first());
}

const inMinutes = (n) => new Date(Date.now() + n * 60_000).toISOString();

describe('gold stars', () => {
  it('colours: blank → black → blue → gold, one star at a time', () => {
    expect(starColours(0)).toEqual(['blank', 'blank', 'blank', 'blank', 'blank']);
    expect(starColours(3)).toEqual(['black', 'black', 'black', 'blank', 'blank']);
    expect(starColours(5)).toEqual(['black', 'black', 'black', 'black', 'black']);
    expect(starColours(7)).toEqual(['blue', 'blue', 'black', 'black', 'black']);
    expect(starColours(14)).toEqual(['gold', 'gold', 'gold', 'gold', 'blue']);
    expect(starColours(15)).toEqual(['gold', 'gold', 'gold', 'gold', 'gold']);
  });

  it('is on after the approval migration, with its own terms page', async () => {
    expect(saved).toMatchObject({ enabled: true, termsUrl: '/gold-stars-terms' });
    const page = await customer({ balance: 0 }).then((u) =>
      u.c.get(`${A}/cms/pages/gold-stars-terms`),
    );
    expect(page.status).toBe(200);
    expect(JSON.stringify(page.body.body)).toContain('picked at random');
    // Apple's rule for prize draws (App Store guideline 5.3.2), once, after the opening.
    const lines = page.body.body.filter((b) => b.text === APPLE_NOT_SPONSOR);
    expect(lines).toHaveLength(1);
    expect(page.body.body[1].text).toBe(APPLE_NOT_SPONSOR);
  });

  it('the Apple line migration keeps staff edits and adds the line only once', async () => {
    const { up } = await import('../../src/db/migrations/20270130000001_gold_stars_apple_line.js');
    const row = await db('cms_pages').where({ slug: 'gold-stars-terms', locale: 'en' }).first();
    const before = row.body;
    try {
      const edited = [
        { type: 'p', text: 'Our own opening.' },
        { type: 'h2', text: 'Rules' },
      ];
      await db('cms_pages')
        .where({ id: row.id })
        .update({ body: JSON.stringify(edited) });
      await up(db);
      await up(db);
      const after = await db('cms_pages').where({ id: row.id }).first();
      const body = typeof after.body === 'string' ? JSON.parse(after.body) : after.body;
      expect(body.map((b) => b.text)).toEqual(['Our own opening.', APPLE_NOT_SPONSOR, 'Rules']);
    } finally {
      await db('cms_pages')
        .where({ id: row.id })
        .update({ body: typeof before === 'string' ? before : JSON.stringify(before) });
    }
  });

  it('when switched off nothing moves; switching on needs a terms link, not a permit', async () => {
    await setSetting(db, 'goldStars', { ...ON, enabled: false });
    const u = await customer({ balance: 0 });
    expect(await funded(u.id)).toBeNull();
    const me = await u.c.get(`${A}/stars`);
    expect(me.body).toMatchObject({ enabled: false, steps: 0 });
    expect((await u.c.post(`${A}/stars/enter`)).status).toBe(404);
    expect((await u.c.get(`${A}/bootstrap`)).body.features.goldStars).toBe(false);

    const owner = await staff(['super_admin']);
    const noTerms = await owner.c.put(`${A}/admin/settings/goldStars`, {
      value: { ...ON, termsUrl: '', permitNumber: '' },
    });
    expect(noTerms.status).toBe(422);
    const sitePage = await owner.c.put(`${A}/admin/settings/goldStars`, {
      value: { ...ON, termsUrl: '/gold-stars-terms', permitNumber: '' },
    });
    expect(sitePage.status).toBe(200);
    const bad = await owner.c.put(`${A}/admin/settings/goldStars`, {
      value: { ...ON, termsUrl: 'javascript:alert(1)' },
    });
    expect(bad.status).toBe(422);
  });

  it('15 qualifying fundings turn all five stars gold; then one entry, and back to blank', async () => {
    await setSetting(db, 'goldStars', ON);
    const u = await customer({ balance: 0 });
    expect((await u.c.get(`${A}/bootstrap`)).body.features.goldStars).toBe(true);

    expect(await funded(u.id, 99_999)).toBeNull(); // below ₦1,000: no star
    for (let i = 1; i <= 5; i++) expect(await funded(u.id)).toBe(i);
    let me = (await u.c.get(`${A}/stars`)).body;
    expect(me.stars).toEqual(['black', 'black', 'black', 'black', 'black']);
    expect(me.canEnter).toBe(false);
    for (let i = 6; i <= 15; i++) await funded(u.id);
    me = (await u.c.get(`${A}/stars`)).body;
    expect(me.stars).toEqual(['gold', 'gold', 'gold', 'gold', 'gold']);
    // A 16th funding is noted but moves nothing.
    expect(await funded(u.id)).toBeNull();
    expect(
      (await u.c.get(`${A}/notifications`)).body.items.some((n) => n.type === 'stars.gold'),
    ).toBe(true);

    // No open draw yet: the gold stars are kept.
    expect(me.canEnter).toBe(false);
    const early = await u.c.post(`${A}/stars/enter`);
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('NO_DRAW');

    const draw = await admin.c.post(`${A}/admin/stars/draws`, {
      title: 'December draw',
      prize: 'A power bank',
      winners: 1,
      closesAt: inMinutes(60),
    });
    expect(draw.status).toBe(201);
    expect(await lastAudit('stars.draw.create', draw.body.id)).toBeTruthy();

    me = (await u.c.get(`${A}/stars`)).body;
    expect(me).toMatchObject({ canEnter: true, draw: { title: 'December draw' } });
    const entry = await u.c.post(`${A}/stars/enter`);
    expect(entry.status).toBe(201);
    expect(entry.body.stars).toMatchObject({
      steps: 0,
      stars: ['blank', 'blank', 'blank', 'blank', 'blank'],
      entries: [{ draw: 'December draw', result: 'waiting' }],
    });
    // Must collect all 15 again before entering again.
    expect((await u.c.post(`${A}/stars/enter`)).body.error.code).toBe('NOT_GOLD');
    expect(await funded(u.id)).toBe(1);

    // Staff see the whole journey.
    const progress = await admin.c.get(`${A}/admin/stars/progress?q=${u.email}`);
    expect(progress.body.items).toEqual([
      expect.objectContaining({ email: u.email, steps: 1, entries: 1 }),
    ]);
    const history = (await admin.c.get(`${A}/admin/stars/customers/${u.publicId}`)).body;
    expect(history.entries).toBe(1);
    const kinds = history.events.map((e) => e.kind);
    expect(kinds.filter((k) => k === 'star')).toHaveLength(16);
    expect(kinds).toContain('funding_full');
    expect(kinds).toContain('entry');
    expect(history.events.find((e) => e.kind === 'entry').draw).toBe('December draw');

    // The draw can only be run once entries close; winners are picked from the entries.
    expect((await admin.c.post(`${A}/admin/stars/draws/${draw.body.id}/run`)).status).toBe(409);
    await db('star_draws')
      .where({ public_id: draw.body.id })
      .update({ closes_at: new Date(Date.now() - 1000) });
    const run = await admin.c.post(`${A}/admin/stars/draws/${draw.body.id}/run`);
    expect(run.status).toBe(200);
    expect(run.body.status).toBe('drawn');
    expect(run.body.winnersList.length).toBe(1);
    expect(await lastAudit('stars.draw.run', draw.body.id)).toBeTruthy();
    expect((await admin.c.post(`${A}/admin/stars/draws/${draw.body.id}/run`)).status).toBe(409);
    const list = (await admin.c.get(`${A}/admin/stars/draws`)).body.items;
    expect(list.find((d) => d.id === draw.body.id)).toMatchObject({ status: 'drawn' });
  });

  it('only promotions staff manage it; draws are validated', async () => {
    const support = await staff(['support']);
    expect((await support.c.get(`${A}/admin/stars/progress`)).status).toBe(403);
    const bad = await admin.c.post(`${A}/admin/stars/draws`, {
      title: 'X',
      prize: '',
      winners: 0,
      closesAt: inMinutes(-5),
    });
    expect(bad.status).toBe(422);
  });
});
