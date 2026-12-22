import { z } from 'zod';
import { formatNaira } from '@nine/shared';
import { HttpError } from '../lib/errors.js';
import { getSetting } from '../services/settings.js';
import { postJournal, systemAccountId, ensureWallet } from '../wallet/ledger.js';
import { notifyLater } from '../notifications/index.js';

/**
 * Loyalty points (Stage 11, off by default): customers earn points on delivered purchases and
 * turn them into wallet credit. Points live in their own ledger (loyalty_points); a redemption
 * posts a real journal from the promotions account to the wallet, so the money ledger stays
 * balanced. Agents and resellers already buy at discounted prices, so they don't earn points.
 * Orders through the API or bulk purchase don't earn either.
 */

const EARN_CHANNELS = ['web', 'ios', 'android', 'schedule'];

export async function loyaltyOn(db) {
  return Boolean((await getSetting(db, 'features'))?.loyalty);
}

export const pointsFor = (totalKobo, cfg) =>
  Math.floor((Number(totalKobo) / 10_000) * Number(cfg.pointsPer100Naira || 0));

export async function pointsBalance(db, userId) {
  const [{ n }] = await db('loyalty_points').where({ user_id: userId }).sum({ n: 'points' });
  return Number(n || 0);
}

/** After a delivered order. Idempotent per order. */
export async function awardPoints(db, transactionId) {
  if (!(await loyaltyOn(db))) return 0;
  const t = await db('transactions as t')
    .join('users as u', 'u.id', 't.user_id')
    .join('services as s', 's.id', 't.service_id')
    .where('t.id', transactionId)
    .first(
      't.id',
      't.user_id',
      't.total',
      't.status',
      't.channel',
      't.reference',
      'u.tier',
      's.short_name',
    );
  if (
    !t ||
    t.status !== 'successful' ||
    t.tier !== 'customer' ||
    !EARN_CHANNELS.includes(t.channel)
  )
    return 0;
  const cfg = await getSetting(db, 'loyalty');
  const points = pointsFor(t.total, cfg);
  if (points <= 0) return 0;
  const inserted = await db('loyalty_points')
    .insert({
      user_id: t.user_id,
      type: 'earn',
      points,
      transaction_id: t.id,
      description: `${t.short_name} purchase ${t.reference}`,
    })
    .onConflict(['transaction_id', 'type'])
    .ignore();
  return inserted?.[0] ? points : 0;
}

/** When a delivered order is reversed, its points go too. Runs inside the reversal. */
export async function reversePoints(trx, t) {
  const earned = await trx('loyalty_points').where({ transaction_id: t.id, type: 'earn' }).first();
  if (!earned) return;
  await trx('loyalty_points')
    .insert({
      user_id: earned.user_id,
      type: 'reverse',
      points: -earned.points,
      transaction_id: t.id,
      description: `Reversed: ${t.reference}`,
    })
    .onConflict(['transaction_id', 'type'])
    .ignore();
}

export async function loyaltySummary(db, userId) {
  const cfg = await getSetting(db, 'loyalty');
  const balance = await pointsBalance(db, userId);
  const history = await db('loyalty_points')
    .where({ user_id: userId })
    .orderBy('id', 'desc')
    .limit(50)
    .select('id', 'type', 'points', 'value', 'description', 'created_at');
  return {
    enabled: await loyaltyOn(db),
    balance,
    worth: balance > 0 ? balance * Number(cfg.pointValue) : 0,
    pointsPer100Naira: Number(cfg.pointsPer100Naira),
    pointValue: Number(cfg.pointValue),
    minRedeem: Number(cfg.minRedeem),
    history: history.map((h) => ({
      id: h.id,
      type: h.type,
      points: h.points,
      value: Number(h.value),
      description: h.description,
      createdAt: h.created_at,
    })),
  };
}

export const redeemSchema = z
  .object({ points: z.coerce.number().int().positive('Enter the points to use') })
  .strict();

/** Turn points into wallet credit through the ledger. */
export async function redeemPoints(db, user, input) {
  if (!(await loyaltyOn(db))) throw new HttpError(404, 'NOT_FOUND', 'Rewards aren’t available.');
  const { points } = redeemSchema.parse(input);
  const cfg = await getSetting(db, 'loyalty');
  if (points < Number(cfg.minRedeem))
    throw new HttpError(422, 'VALIDATION_ERROR', `Use at least ${cfg.minRedeem} points`, {
      fields: { points: `Use at least ${cfg.minRedeem} points` },
    });
  const wallet = await ensureWallet(db, user.id);
  const value = points * Number(cfg.pointValue);
  await db.transaction(async (trx) => {
    // Lock the user's row so two redemptions can't spend the same points.
    await trx('users').where({ id: user.id }).forUpdate().first('id');
    const [{ n }] = await trx('loyalty_points').where({ user_id: user.id }).sum({ n: 'points' });
    if (Number(n || 0) < points)
      throw new HttpError(422, 'VALIDATION_ERROR', 'You don’t have that many points', {
        fields: { points: `You have ${Number(n || 0)} points` },
      });
    const [id] = await trx('loyalty_points').insert({
      user_id: user.id,
      type: 'redeem',
      points: -points,
      value,
      description: `Turned into ${formatNaira(value)} wallet credit`,
    });
    await postJournal(trx, {
      type: 'loyalty',
      description: `Loyalty points redeemed (${points})`,
      sourceType: 'loyalty_redemption',
      sourceId: id,
      lines: [
        { accountId: await systemAccountId(trx, 'promotions'), amount: -value },
        { accountId: wallet.account_id, amount: value },
      ],
    });
  });
  notifyLater(db, user.id, {
    category: 'wallet',
    type: 'loyalty.redeemed',
    title: `${formatNaira(value)} added to your wallet`,
    body: `You turned ${points} points into wallet credit.`,
    link: '/app/rewards',
  });
  return { points, value };
}
