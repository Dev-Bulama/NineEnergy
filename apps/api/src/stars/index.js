import crypto from 'node:crypto';
import { z } from 'zod';
import { HttpError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { getSetting } from '../services/settings.js';
import { notifyLater } from '../notifications/index.js';

/**
 * Gold Stars: a promotion with a prize draw. Each customer has 5 stars that start blank. Every
 * wallet funding of at least the minimum moves one star one colour: the first five fundings
 * turn the stars black one by one, the next five blue, the last five gold (15 steps). With all
 * five gold, the customer posts an entry into the open draw; the stars go back to blank and
 * the journey starts again. Customers can enter as many times as they complete it; every step
 * and entry is kept. Staff see everyone's progress and run the draws.
 *
 * Off until switched on in Admin › Settings (Gold Stars): a prize draw tied to purchases
 * needs regulatory approval and published terms before it runs.
 */

export const STEPS = 15;
export const COLOURS = ['blank', 'black', 'blue', 'gold'];

export async function starsSettings(db) {
  return {
    enabled: false,
    minFunding: 100_000,
    termsUrl: '',
    permitNumber: '',
    ...((await getSetting(db, 'goldStars')) || {}),
  };
}

/** Colour of each of the 5 stars after `steps` qualifying fundings (0–15). */
export function starColours(steps) {
  return Array.from({ length: 5 }, (_, i) => {
    let level = 0;
    for (let k = 0; k < 3; k++) if (steps >= i + 1 + 5 * k) level = k + 1;
    return COLOURS[level];
  });
}

const card = async (db, userId) =>
  (await db('star_cards').where({ user_id: userId }).first()) || { steps: 0, entries: 0 };

/** After a successful funding. Idempotent per funding; ignored when off or below the minimum. */
export async function awardStar(db, funding) {
  const cfg = await starsSettings(db);
  if (!cfg.enabled || Number(funding.amount) < Number(cfg.minFunding)) return null;
  const out = await db.transaction(async (trx) => {
    await trx('star_cards')
      .insert({ user_id: funding.user_id, steps: 0, entries: 0 })
      .onConflict('user_id')
      .ignore();
    const c = await trx('star_cards').where({ user_id: funding.user_id }).forUpdate().first();
    if (await trx('star_events').where({ funding_id: funding.id }).first('id')) return null;
    if (Number(c.steps) >= STEPS) {
      // All gold already: the funding is noted but moves nothing until they post an entry.
      await trx('star_events').insert({
        user_id: funding.user_id,
        funding_id: funding.id,
        kind: 'funding_full',
        steps_after: STEPS,
      });
      return null;
    }
    const steps = Number(c.steps) + 1;
    await trx('star_cards')
      .where({ user_id: funding.user_id })
      .update({ steps, updated_at: trx.fn.now() });
    await trx('star_events').insert({
      user_id: funding.user_id,
      funding_id: funding.id,
      kind: 'star',
      steps_after: steps,
    });
    return steps;
  });
  if (out === STEPS)
    notifyLater(db, funding.user_id, {
      category: 'offers',
      type: 'stars.gold',
      title: 'All five stars are gold!',
      body: 'Post your entry into the Gold Stars draw.',
      link: '/app/stars',
    });
  return out;
}

export const onFundedStars = (db, funding) =>
  awardStar(db, funding).catch((err) => logger.error({ err: err.message }, 'gold star failed'));

async function openDraw(db) {
  return db('star_draws')
    .where({ status: 'open' })
    .where('closes_at', '>', new Date())
    .orderBy('closes_at')
    .first();
}

const serializeDraw = (d, extra = {}) => ({
  id: d.public_id,
  title: d.title,
  prize: d.prize,
  winners: Number(d.winners),
  closesAt: d.closes_at,
  status: d.status,
  drawnAt: d.drawn_at,
  ...extra,
});

export async function myStars(db, userId) {
  const cfg = await starsSettings(db);
  const c = await card(db, userId);
  const draw = cfg.enabled ? await openDraw(db) : null;
  const entries = await db('star_entries as e')
    .join('star_draws as d', 'd.id', 'e.draw_id')
    .where('e.user_id', userId)
    .orderBy('e.id', 'desc')
    .limit(50)
    .select('e.public_id', 'e.created_at', 'e.is_winner', 'd.title', 'd.status');
  return {
    enabled: Boolean(cfg.enabled),
    minFunding: Number(cfg.minFunding),
    termsUrl: cfg.termsUrl || null,
    permitNumber: cfg.permitNumber || null,
    steps: Number(c.steps),
    stars: starColours(Number(c.steps)),
    canEnter: Boolean(draw) && Number(c.steps) >= STEPS,
    draw: draw ? serializeDraw(draw) : null,
    entries: entries.map((e) => ({
      id: e.public_id,
      draw: e.title,
      at: e.created_at,
      result: e.is_winner ? 'won' : e.status === 'drawn' ? 'not_drawn' : 'waiting',
    })),
  };
}

/** Post an entry: needs all five stars gold and an open draw. The stars go back to blank. */
export async function enterDraw(db, userId) {
  const cfg = await starsSettings(db);
  if (!cfg.enabled) throw new HttpError(404, 'NOT_FOUND', 'Gold Stars isn’t running right now.');
  const draw = await openDraw(db);
  if (!draw)
    throw new HttpError(
      409,
      'NO_DRAW',
      'No draw is open right now. Your gold stars are kept until the next one.',
    );
  return db.transaction(async (trx) => {
    const c = await trx('star_cards').where({ user_id: userId }).forUpdate().first();
    if (!c || Number(c.steps) < STEPS)
      throw new HttpError(409, 'NOT_GOLD', 'All five stars must be gold before you can enter.');
    const publicId = crypto.randomUUID();
    const [id] = await trx('star_entries').insert({
      public_id: publicId,
      draw_id: draw.id,
      user_id: userId,
    });
    await trx('star_cards')
      .where({ user_id: userId })
      .update({ steps: 0, entries: Number(c.entries) + 1, updated_at: trx.fn.now() });
    await trx('star_events').insert({
      user_id: userId,
      kind: 'entry',
      steps_after: 0,
      entry_id: id,
    });
    return { id: publicId, draw: serializeDraw(draw) };
  });
}

// ── Staff ────────────────────────────────────────────────────────────────────

export const progressFilters = z.object({
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

/** Every customer in the promotion: their stars now, entries so far, last activity. */
export async function listProgress(db, { q, page }, pageSize = 25) {
  const base = db('star_cards as c')
    .join('users as u', 'u.id', 'c.user_id')
    .modify((qb) => {
      if (q)
        qb.where((w) =>
          w
            .where('u.email', 'like', `%${q}%`)
            .orWhere('u.first_name', 'like', `%${q}%`)
            .orWhere('u.last_name', 'like', `%${q}%`)
            .orWhere('u.phone', 'like', `%${q.replace(/\D/g, '') || q}%`),
        );
    });
  const [{ n }] = await base.clone().count({ n: '*' });
  const rows = await base
    .clone()
    .orderBy('c.updated_at', 'desc')
    .limit(pageSize)
    .offset((page - 1) * pageSize)
    .select(
      'u.public_id',
      'u.first_name',
      'u.last_name',
      'u.email',
      'c.steps',
      'c.entries',
      'c.updated_at',
    );
  const [{ gold }] = await db('star_cards').where('steps', '>=', STEPS).count({ gold: '*' });
  const [{ entries }] = await db('star_entries').count({ entries: '*' });
  return {
    total: Number(n),
    summary: { customers: Number(n), allGold: Number(gold), entries: Number(entries) },
    items: rows.map((r) => ({
      userId: r.public_id,
      name: `${r.first_name} ${r.last_name}`,
      email: r.email,
      steps: Number(r.steps),
      stars: starColours(Number(r.steps)),
      entries: Number(r.entries),
      updatedAt: r.updated_at,
    })),
  };
}

/** One customer's full history: every star, every entry. */
export async function customerHistory(db, userPublicId) {
  const user = await db('users')
    .where({ public_id: userPublicId })
    .first('id', 'first_name', 'last_name');
  if (!user) throw new HttpError(404, 'NOT_FOUND', 'Customer not found.');
  const c = await card(db, user.id);
  const events = await db('star_events as e')
    .leftJoin('wallet_fundings as f', 'f.id', 'e.funding_id')
    .leftJoin('star_entries as s', 's.id', 'e.entry_id')
    .leftJoin('star_draws as d', 'd.id', 's.draw_id')
    .where('e.user_id', user.id)
    .orderBy('e.id', 'desc')
    .limit(500)
    .select(
      'e.kind',
      'e.steps_after',
      'e.created_at',
      'f.reference',
      'f.amount',
      'd.title as draw',
    );
  return {
    name: `${user.first_name} ${user.last_name}`,
    steps: Number(c.steps),
    stars: starColours(Number(c.steps)),
    entries: Number(c.entries),
    events: events.map((e) => ({
      kind: e.kind,
      stepsAfter: Number(e.steps_after),
      stars: starColours(Number(e.steps_after)),
      at: e.created_at,
      funding: e.reference ? { reference: e.reference, amount: Number(e.amount) } : null,
      draw: e.draw || null,
    })),
  };
}

export const drawSchema = z
  .object({
    title: z.string().trim().min(2, 'Required').max(100),
    prize: z.string().trim().min(2, 'Describe the prize').max(500),
    winners: z.number().int().min(1).max(1000),
    closesAt: z.iso.datetime({ offset: true, error: 'Pick when entries close' }),
  })
  .strict();

export async function listDraws(db) {
  const rows = await db('star_draws').orderBy('id', 'desc').limit(100);
  const counts = Object.fromEntries(
    (await db('star_entries').groupBy('draw_id').select('draw_id').count({ n: '*' })).map((r) => [
      r.draw_id,
      Number(r.n),
    ]),
  );
  return { items: rows.map((d) => serializeDraw(d, { entries: counts[d.id] || 0 })) };
}

export async function createDraw(db, staffId, body) {
  const input = drawSchema.parse(body);
  if (new Date(input.closesAt) <= new Date())
    throw new HttpError(422, 'VALIDATION_ERROR', 'Entries must close in the future.', {
      fields: { closesAt: 'Pick a future time' },
    });
  const publicId = crypto.randomUUID();
  await db('star_draws').insert({
    public_id: publicId,
    title: input.title,
    prize: input.prize,
    winners: input.winners,
    closes_at: new Date(input.closesAt),
    created_by: staffId,
  });
  return serializeDraw(await db('star_draws').where({ public_id: publicId }).first(), {
    entries: 0,
  });
}

/** Pick winners at random (cryptographically) from the draw's entries; one win per customer. */
export async function runDraw(db, staffId, publicId) {
  const d = await db('star_draws').where({ public_id: publicId }).first();
  if (!d) throw new HttpError(404, 'NOT_FOUND', 'Draw not found.');
  if (d.status === 'drawn') throw new HttpError(409, 'ALREADY_DRAWN', 'This draw has been run.');
  if (new Date(d.closes_at) > new Date())
    throw new HttpError(409, 'STILL_OPEN', 'Entries are still open. Run it after it closes.');
  const winners = await db.transaction(async (trx) => {
    const row = await trx('star_draws').where({ id: d.id }).forUpdate().first('status');
    if (row.status === 'drawn')
      throw new HttpError(409, 'ALREADY_DRAWN', 'This draw has been run.');
    const entries = await trx('star_entries').where({ draw_id: d.id }).select('id', 'user_id');
    const pool = [...entries];
    const picked = [];
    const users = new Set();
    while (picked.length < Number(d.winners) && pool.length) {
      const [e] = pool.splice(crypto.randomInt(pool.length), 1);
      if (users.has(e.user_id)) continue;
      users.add(e.user_id);
      picked.push(e);
    }
    if (picked.length)
      await trx('star_entries')
        .whereIn(
          'id',
          picked.map((e) => e.id),
        )
        .update({ is_winner: true });
    await trx('star_draws')
      .where({ id: d.id })
      .update({ status: 'drawn', drawn_at: trx.fn.now(), drawn_by: staffId });
    return picked;
  });
  for (const w of winners)
    notifyLater(
      db,
      w.user_id,
      {
        category: 'offers',
        type: 'stars.won',
        title: `You won the ${d.title} draw!`,
        body: `Prize: ${d.prize}. Our team will contact you.`,
        link: '/app/stars',
      },
      { email: true, always: true },
    );
  const names = await db('star_entries as e')
    .join('users as u', 'u.id', 'e.user_id')
    .where({ 'e.draw_id': d.id, 'e.is_winner': true })
    .select('u.public_id', 'u.first_name', 'u.last_name', 'u.email');
  return {
    ...serializeDraw(await db('star_draws').where({ id: d.id }).first()),
    winnersList: names.map((u) => ({
      userId: u.public_id,
      name: `${u.first_name} ${u.last_name}`,
      email: u.email,
    })),
  };
}
