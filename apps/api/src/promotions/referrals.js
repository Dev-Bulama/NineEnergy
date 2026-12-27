import { formatNaira } from '@nine/shared';
import { logger } from '../lib/logger.js';
import { getSetting } from '../services/settings.js';
import { postJournal, systemAccountId, ensureWallet } from '../wallet/ledger.js';
import { notifyLater } from '../notifications/index.js';

/**
 * Referral bonus: paid once per referred customer, on their first qualifying event
 * (`referrals.trigger`: first_funding or first_purchase, at least `minAmount`). Paid from the
 * promotions account; the unique referee_id makes it exactly-once.
 */
export async function maybeRewardReferral(db, refereeId, trigger, amount) {
  const cfg = await getSetting(db, 'referrals');
  if (!cfg?.enabled || cfg.trigger !== trigger || amount < (cfg.minAmount || 0)) return null;
  const referee = await db('users')
    .where({ id: refereeId })
    .first('id', 'referred_by', 'first_name');
  if (!referee?.referred_by) return null;
  if (await db('referral_rewards').where({ referee_id: refereeId }).first('id')) return null;
  const referrer = await db('users')
    .where({ id: referee.referred_by, status: 'active' })
    .first('id', 'first_name');
  // Marketers bring customers in with their marketer code and earn no referral bonus, even
  // through their personal code.
  const marketer = referrer
    ? await db('marketers').where({ user_id: referrer.id }).first('id')
    : null;
  const a = referrer && !marketer ? Number(cfg.referrerBonus) || 0 : 0;
  const b = Number(cfg.refereeBonus) || 0;
  if (referrer) await ensureWallet(db, referrer.id);
  await ensureWallet(db, refereeId);

  let reward;
  try {
    reward = await db.transaction(async (trx) => {
      const [id] = await trx('referral_rewards').insert({
        referrer_id: referee.referred_by,
        referee_id: refereeId,
        trigger,
        trigger_amount: amount,
        referrer_amount: a,
        referee_amount: b,
        status: a + b > 0 ? 'credited' : 'skipped',
        note: !referrer
          ? 'Referrer account inactive'
          : marketer
            ? 'Marketers get no referral bonus'
            : null,
      });
      if (a + b > 0) {
        const acct = async (userId) =>
          (await trx('wallets').where({ user_id: userId }).first('account_id')).account_id;
        const lines = [{ accountId: await systemAccountId(trx, 'promotions'), amount: -(a + b) }];
        if (a) lines.push({ accountId: await acct(referrer.id), amount: a });
        if (b) lines.push({ accountId: await acct(refereeId), amount: b });
        await postJournal(trx, {
          type: 'referral',
          description: `Referral bonus · ${referee.first_name}`,
          sourceType: 'referral_reward',
          sourceId: id,
          lines,
        });
      }
      return { id, a, b };
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return null; // a concurrent event already rewarded
    throw err;
  }
  if (reward.a)
    notifyLater(
      db,
      referrer.id,
      {
        category: 'wallet',
        type: 'referral_bonus',
        title: `You earned ${formatNaira(reward.a)}`,
        body: `${referee.first_name} joined with your referral code. ${formatNaira(reward.a)} has been added to your wallet.`,
        link: '/app/referrals',
      },
      { email: true },
    );
  if (reward.b)
    notifyLater(
      db,
      refereeId,
      {
        category: 'wallet',
        type: 'referral_bonus',
        title: `Welcome bonus: ${formatNaira(reward.b)}`,
        body: `Thanks for joining with a referral code. ${formatNaira(reward.b)} has been added to your wallet.`,
        link: '/app/wallet',
      },
      { email: true },
    );
  return reward;
}

export const onFunded = (db, funding) =>
  maybeRewardReferral(db, funding.user_id, 'first_funding', Number(funding.amount)).catch((err) =>
    logger.error({ err: err.message }, 'referral reward failed'),
  );

/** Referral summary for the user's Referrals page. */
export async function referralSummary(db, user) {
  const cfg = await getSetting(db, 'referrals');
  const rows = await db('referral_rewards as r')
    .join('users as u', 'u.id', 'r.referee_id')
    .where('r.referrer_id', user.id)
    .orderBy('r.id', 'desc')
    .limit(100)
    .select('r.referrer_amount', 'r.status', 'r.created_at', 'u.first_name', 'u.last_name');
  const [{ joined }] = await db('users').where({ referred_by: user.id }).count({ joined: '*' });
  return {
    code: user.referral_code,
    program: {
      enabled: Boolean(cfg?.enabled),
      trigger: cfg?.trigger,
      minAmount: cfg?.minAmount || 0,
      referrerBonus: cfg?.referrerBonus || 0,
      refereeBonus: cfg?.refereeBonus || 0,
    },
    joined: Number(joined),
    rewarded: rows.filter((r) => r.status === 'credited').length,
    earned: rows.reduce((s, r) => s + Number(r.referrer_amount), 0),
    // Only a first name and initial: referees' details stay private.
    history: rows.map((r) => ({
      name: `${r.first_name} ${r.last_name.charAt(0)}.`,
      amount: Number(r.referrer_amount),
      status: r.status,
      at: r.created_at,
    })),
  };
}
