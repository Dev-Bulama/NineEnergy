import { normalizeNgPhone, formatNaira } from '@nine/shared';
import { queueTransactionEvent } from '../reseller/webhooks.js';
import { HttpError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { encrypt } from '../lib/crypto.js';
import { parseJson } from '../lib/json.js';
import { verifyPin } from '../auth/pin.js';
import { getSetting } from '../services/settings.js';
import { postJournal, systemAccountId, ensureWallet, newReference } from '../wallet/ledger.js';
import { loadService, loadRules } from '../catalogue/service.js';
import { quoteOrder } from '../catalogue/pricing.js';
import { vtpass, ProviderNoResponse } from '../vtpass/client.js';
import {
  newRequestId,
  koboToNaira,
  classify,
  extractReceipt,
  verifyInfo,
  failureMessage,
} from '../vtpass/mapping.js';
import { notify } from '../notifications/index.js';
import { evaluatePromo } from '../promotions/promo.js';
import { awardCashback, clawbackCashback } from '../promotions/cashback.js';
import { awardPoints, reversePoints } from '../promotions/loyalty.js';
import { awardGiftPoint, reverseGiftPoint, settleGiftTransaction } from '../giftshop/index.js';
import { maybeRewardReferral } from '../promotions/referrals.js';
import { mirrorResponse } from '../vtpass/mirror.js';

/** Requery schedule after a pending result (VTpass: always requery unclear outcomes). */
export const REQUERY_BACKOFF_MS = [30_000, 120_000, 300_000, 900_000, 3_600_000];
const GIVE_UP_AFTER_MS = 24 * 3_600_000;
const UNKNOWN_REQUEST_GRACE_MS = 2 * 60_000;
const FINAL = new Set(['successful', 'failed', 'reversed']);

// ── Verification (meter / smartcard / profile) ─────────────────────────────────────────
// Results are cached per user for 20 minutes so the purchase doesn't verify twice.
const verifyCache = new Map();
const VERIFY_TTL = 20 * 60_000;
const vkey = (userId, code, beneficiary, type) => `${userId}|${code}|${beneficiary}|${type || ''}`;

export async function verifyBeneficiary(db, user, { service: code, beneficiary, variation }) {
  const { service } = await loadService(db, code, { forPurchase: true });
  if (service.verify === 'none') return { ok: true, skipped: true };
  const k = vkey(user.id, service.code, beneficiary, variation);
  const hit = verifyCache.get(k);
  if (hit && hit.at > Date.now() - VERIFY_TTL) return hit.info;
  const client = await vtpass(db);
  let res;
  try {
    res = await client.verify({
      billersCode: beneficiary,
      serviceID: service.code,
      ...(variation ? { type: variation } : {}),
    });
  } catch (err) {
    if (err instanceof ProviderNoResponse)
      throw new HttpError(
        503,
        'PROVIDER_UNAVAILABLE',
        'We couldn’t reach the biller to verify. Please try again.',
      );
    throw err;
  }
  const info = verifyInfo(res);
  if (info.ok) {
    verifyCache.set(k, { at: Date.now(), info });
    if (verifyCache.size > 5000) verifyCache.delete(verifyCache.keys().next().value);
  }
  return info;
}

// ── Building and validating an order ──────────────────────────────────────────────────

export function toLocalPhone(input) {
  const e164 = normalizeNgPhone(input || '');
  return e164 ? `0${e164.slice(4)}` : null;
}

function checkPattern(field, value) {
  const v = parseJson(field.validation, null);
  if (v?.pattern && !new RegExp(v.pattern).test(value)) {
    throw new HttpError(422, 'VALIDATION_ERROR', `Enter a valid ${field.label.toLowerCase()}.`, {
      fields: {
        [field.key === 'beneficiary' ? 'beneficiary' : field.key]:
          `Enter a valid ${field.label.toLowerCase()}`,
      },
    });
  }
}

/**
 * Resolve service, variation, beneficiary and price. Shared by /quote and /purchases.
 * @returns {Promise<{service, category, variation, beneficiary, phone, quantity, subscriptionType, verification, quote}>}
 */
export async function buildOrder(db, user, input, { verify = true, quoteOnly = false } = {}) {
  const { service, category, fields, variations } = await loadService(db, input.service, {
    forPurchase: true,
  });
  if (service.provider !== 'vtpass')
    throw new HttpError(422, 'SERVICE_UNAVAILABLE', 'This service isn’t available right now.');
  const fieldMap = Object.fromEntries(fields.map((f) => [f.key, f]));
  const err = (key, message) =>
    new HttpError(422, 'VALIDATION_ERROR', message, { fields: { [key]: message } });

  // Beneficiary
  let beneficiary = (input.beneficiary || '').trim();
  const bf = fieldMap.beneficiary;
  // A quote can be priced before the beneficiary is typed in.
  if (quoteOnly && !beneficiary) {
    // nothing to validate yet
  } else if (bf?.type === 'phone') {
    beneficiary = toLocalPhone(beneficiary);
    if (!beneficiary) throw err('beneficiary', 'Enter a valid Nigerian phone number');
  } else if (bf) {
    beneficiary = beneficiary.replace(/\s+/g, '');
    if (!beneficiary) throw err('beneficiary', `Enter the ${bf.label.toLowerCase()}`);
    checkPattern(bf, beneficiary);
  }

  // Contact phone (falls back to the account phone)
  let phone = null;
  if (fieldMap.phone) {
    phone = input.phone ? toLocalPhone(input.phone) : toLocalPhone(user.phone);
    if (!phone) throw err('phone', 'Enter a valid Nigerian phone number');
  } else if (bf?.type === 'phone') phone = beneficiary || null;
  else phone = toLocalPhone(user.phone);

  const subscriptionType = fieldMap.subscription_type ? input.subscriptionType || 'change' : null;
  const quantity = fieldMap.quantity ? input.quantity || 1 : 1;

  // Variation
  let variation = null;
  const needsVariation =
    fieldMap.variation && (fieldMap.variation.required || subscriptionType === 'change');
  if (input.variation || needsVariation) {
    variation = variations.find((v) => v.code === input.variation);
    if (!variation)
      throw err('variation', `Choose a ${fieldMap.variation?.label.toLowerCase() || 'plan'}`);
  }
  if (subscriptionType === 'renew') variation = null;

  // Verification
  let verification = null;
  if (service.verify !== 'none' && verify) {
    verification = await verifyBeneficiary(db, user, {
      service: service.code,
      beneficiary,
      variation: variation?.code,
    });
    if (!verification.ok) throw err('beneficiary', verification.message);
  }

  // Amount
  let amount = input.amount;
  if (subscriptionType === 'renew') {
    amount = verification?.renewalAmount;
    if (!amount)
      throw err(
        'subscriptionType',
        'Renewal isn’t available for this card. Choose “Change bouquet”.',
      );
  }
  const open = !variation?.fixed_price;
  if (open) {
    if (!Number.isSafeInteger(amount) || amount <= 0) throw err('amount', 'Enter an amount');
    const min = Math.max(Number(service.min_amount) || 0, 100, verification?.minimumAmount || 0);
    const max = Number(service.max_amount) || 0;
    if (amount < min) throw err('amount', `The minimum is ${formatNaira(min)}`);
    if (max && amount > max) throw err('amount', `The maximum is ${formatNaira(max)}`);
  }

  const quote = quoteOrder({
    service,
    variation,
    amount: open ? amount : undefined,
    quantity,
    tier: user.tier || 'customer',
    rules: await loadRules(db),
  });
  const { maxPerTransaction } = await getSetting(db, 'purchases.limits');
  if (quote.total > maxPerTransaction)
    throw err('amount', `The maximum per purchase is ${formatNaira(maxPerTransaction)}`);
  quote.promoDiscount = 0;
  if (input.promoCode) {
    const { promo, discount } = await evaluatePromo(db, user, input.promoCode, {
      service,
      total: quote.total,
    });
    quote.promo = { code: promo.code, description: promo.description, discount };
    quote.promoDiscount = discount;
    quote.discount += discount;
    quote.total -= discount;
  }
  return {
    service,
    category,
    variation,
    beneficiary,
    phone,
    quantity,
    subscriptionType,
    verification,
    quote,
  };
}

function payPayload(txn, order) {
  const { service, variation, subscriptionType, quantity } = order;
  const body = {
    request_id: txn.request_id,
    serviceID: service.code,
    billersCode: txn.beneficiary,
    phone: txn.phone,
  };
  if (variation) body.variation_code = variation.code;
  // Open-amount items send the face value; fixed-price ones let VTpass use its own price.
  if (!variation?.fixed_price) body.amount = koboToNaira(txn.amount);
  if (subscriptionType) body.subscription_type = subscriptionType;
  if (quantity > 1 || order.category.slug === 'tv-subscription') body.quantity = quantity;
  return body;
}

// ── Purchase ──────────────────────────────────────────────────────────────────────────

/**
 * Buy a service with the wallet. Debit and order creation are one DB transaction; the
 * provider call happens after commit (no locks held over the network). Idempotent per
 * (user, Idempotency-Key).
 */
export async function createPurchase(
  db,
  user,
  input,
  {
    idempotencyKey = null,
    channel = 'web',
    scheduledId = null,
    skipPin = false,
    clientReference = null,
    bulkBatchId = null,
  } = {},
) {
  if (idempotencyKey) {
    const prior = await db('transactions')
      .where({ user_id: user.id, idempotency_key: idempotencyKey })
      .first();
    if (prior) return prior;
  }
  const order = await buildOrder(db, user, input);
  const client = await vtpass(db); // fails with 503 before any money moves if VTpass isn't configured
  // Scheduled runs were authorised with the PIN when the schedule was created.
  if (!skipPin) await verifyPin(db, user.id, input.pin);
  await ensureWallet(db, user.id);

  let txn;
  try {
    txn = await db.transaction(async (trx) => {
      // Re-check the promo code under a row lock so usage limits hold under concurrency.
      let promo = null;
      if (order.quote.promo) {
        ({ promo } = await evaluatePromo(
          trx,
          user,
          order.quote.promo.code,
          { service: order.service, total: order.quote.total + order.quote.promoDiscount },
          { trx },
        ));
      }
      await checkDailyLimit(trx, user, order.quote.total);
      const reference = newReference('TXN');
      const [id] = await trx('transactions').insert({
        reference,
        request_id: newRequestId(),
        user_id: user.id,
        service_id: order.service.id,
        variation_id: order.variation?.id || null,
        beneficiary: order.beneficiary,
        phone: order.phone,
        quantity: order.quantity,
        amount: order.quote.amount,
        fee: order.quote.fee,
        discount: order.quote.discount,
        total: order.quote.total,
        promo_discount: order.quote.promoDiscount,
        scheduled_purchase_id: scheduledId,
        status: 'processing',
        customer_name: order.verification?.customerName || null,
        customer_address: order.verification?.address || null,
        meta: JSON.stringify({
          subscriptionType: order.subscriptionType,
          variationName: order.variation?.name || null,
          category: order.category.slug,
          verification: order.verification && { ...order.verification, ok: undefined },
        }),
        channel,
        idempotency_key: idempotencyKey,
        client_reference: clientReference,
        bulk_batch_id: bulkBatchId,
        // Safety net: if the process dies before calling VTpass, the requery job settles it.
        next_requery_at: new Date(Date.now() + UNKNOWN_REQUEST_GRACE_MS),
      });
      const wallet = await trx('wallets').where({ user_id: user.id }).first('account_id');
      await postJournal(trx, {
        type: 'purchase',
        description: `${order.service.short_name || order.service.name} · ${order.beneficiary}`,
        sourceType: 'transaction',
        sourceId: id,
        createdBy: user.id,
        lines: [
          { accountId: wallet.account_id, amount: -order.quote.total },
          { accountId: await systemAccountId(trx, 'salesPending'), amount: order.quote.total },
        ],
      });
      if (promo)
        await trx('promo_redemptions').insert({
          promo_code_id: promo.id,
          user_id: user.id,
          transaction_id: id,
          discount: order.quote.promoDiscount,
        });
      await trx('transaction_events').insert({
        transaction_id: id,
        status: 'processing',
        note: 'Wallet debited',
      });
      return trx('transactions').where({ id }).first();
    });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY' && idempotencyKey) {
      const prior = await db('transactions')
        .where({ user_id: user.id, idempotency_key: idempotencyKey })
        .first();
      if (prior) return prior;
    }
    throw e;
  }

  if (input.saveBeneficiary) {
    await saveBeneficiary(db, user.id, order, input.nickname).catch((err) =>
      logger.warn({ err: err.message }, 'save beneficiary failed'),
    );
  } else {
    await db('beneficiaries')
      .where({ user_id: user.id, service_id: order.service.id, beneficiary: order.beneficiary })
      .update({ last_used_at: new Date() });
  }

  await db('transactions').where({ id: txn.id }).update({ provider_called_at: new Date() });
  let res = null;
  try {
    res = await client.pay(payPayload(txn, order));
  } catch (err) {
    if (err.code === 'PROVIDER_AUTH')
      res = { code: '087', response_description: 'INVALID CREDENTIALS' };
    else if (!(err instanceof ProviderNoResponse))
      logger.error({ err: err.message, ref: txn.reference }, 'vtpass pay error');
  }
  await applyOutcome(db, txn.id, res, { source: 'pay' });
  return db('transactions').where({ id: txn.id }).first();
}

export async function saveBeneficiary(db, userId, order, nickname) {
  await db('beneficiaries')
    .insert({
      user_id: userId,
      service_id: order.service.id,
      beneficiary: order.beneficiary,
      nickname: nickname || order.verification?.customerName || null,
      meta: JSON.stringify({
        variation: order.variation?.code || null,
        customerName: order.verification?.customerName || null,
      }),
      last_used_at: new Date(),
    })
    .onConflict(['user_id', 'service_id', 'beneficiary'])
    .merge(['nickname', 'meta', 'last_used_at']);
}

// ── Outcomes ──────────────────────────────────────────────────────────────────────────

/**
 * Apply a pay/requery result to a transaction. Locks the row, so concurrent requery jobs,
 * webhooks and user "check status" clicks settle each order exactly once.
 * @param {object|null} res  VTpass JSON, or null when no usable response arrived
 */
export async function applyOutcome(
  db,
  transactionId,
  res,
  { source = 'requery', actorId = null } = {},
) {
  let cls = res
    ? classify(res)
    : { outcome: 'pending', code: null, status: null, message: 'No response from provider' };
  const notify = [];
  const result = await db.transaction(async (trx) => {
    const t = await trx('transactions').where({ id: transactionId }).forUpdate().first();
    if (!t) return null;
    const age = Date.now() - new Date(t.provider_called_at || t.created_at).getTime();
    if (cls.outcome === 'unknown_request') {
      // VTpass never received it: safe to refund once the grace period has passed.
      cls =
        !t.provider_called_at || age > UNKNOWN_REQUEST_GRACE_MS
          ? { ...cls, outcome: 'failed', message: 'Not received by provider' }
          : { ...cls, outcome: 'pending' };
    }
    const providerFields = {
      provider_code: cls.code,
      provider_status: cls.status,
      provider_message: cls.message,
    };

    if (FINAL.has(t.status) && !(t.status === 'successful' && cls.outcome === 'reversed')) return t; // nothing to do

    const ids = {
      wallet: (await trx('wallets').where({ user_id: t.user_id }).first('account_id')).account_id,
      pending: await systemAccountId(trx, 'salesPending'),
      provider: await systemAccountId(trx, 'providerVtpass'),
      revenue: await systemAccountId(trx, 'salesRevenue'),
    };
    const total = Number(t.total);
    const lines = (arr) => arr.filter((l) => l.amount !== 0);
    const event = (status, note) =>
      trx('transaction_events').insert({
        transaction_id: t.id,
        status,
        note: note?.slice(0, 255) || null,
        actor_id: actorId,
      });

    if (cls.outcome === 'successful') {
      const { secrets, info, sanitized } = extractReceipt(res);
      const cost = info.providerTotal ?? Number(t.amount);
      await postJournal(trx, {
        type: 'settlement',
        description: `Settled ${t.reference}`,
        sourceType: 'transaction',
        sourceId: t.id,
        lines: lines([
          { accountId: ids.pending, amount: -total },
          { accountId: ids.provider, amount: cost },
          { accountId: ids.revenue, amount: total - cost },
        ]),
      });
      const meta = parseJson(t.meta, {});
      await trx('transactions')
        .where({ id: t.id })
        .update({
          ...providerFields,
          status: 'successful',
          cost,
          commission: info.commission,
          profit: total - cost,
          provider_transaction_id: info.providerTransactionId,
          provider_response: JSON.stringify(sanitized).slice(0, 60_000),
          secrets_enc: secrets ? encrypt(JSON.stringify(secrets)) : null,
          customer_name: t.customer_name || info.customerName,
          customer_address: t.customer_address || info.customerAddress,
          meta: JSON.stringify({
            ...meta,
            units: info.units,
            tokenAmount: info.tokenAmount,
            tax: info.tax,
            exchangeReference: info.exchangeReference,
          }),
          next_requery_at: null,
          needs_review: false,
          completed_at: new Date(),
        });
      await event('successful', `Delivered (${source})`);
      notify.push({ kind: 'success', token: secrets?.token, units: info.units });
      return { ...t, status: 'successful' };
    }

    if (cls.outcome === 'failed' || (cls.outcome === 'reversed' && t.status !== 'successful')) {
      await postJournal(trx, {
        type: 'refund',
        description: `Refund ${t.reference}`,
        sourceType: 'transaction',
        sourceId: t.id,
        lines: [
          { accountId: ids.pending, amount: -total },
          { accountId: ids.wallet, amount: total },
        ],
      });
      await trx('promo_redemptions').where({ transaction_id: t.id }).update({ status: 'released' });
      const status = cls.outcome === 'reversed' ? 'reversed' : 'failed';
      await trx('transactions')
        .where({ id: t.id })
        .update({
          ...providerFields,
          status,
          provider_response: res ? JSON.stringify(res).slice(0, 60_000) : null,
          next_requery_at: null,
          needs_review: false,
          completed_at: new Date(),
        });
      await event(status, `${cls.message || 'Failed'} — refunded to wallet`);
      notify.push({ kind: 'refund', reason: failureMessage(cls.code) });
      return { ...t, status };
    }

    if (cls.outcome === 'reversed' && t.status === 'successful') {
      const cost = Number(t.cost ?? t.amount);
      await postJournal(trx, {
        type: 'reversal',
        description: `Reversal ${t.reference}`,
        sourceType: 'transaction',
        sourceId: t.id,
        lines: lines([
          { accountId: ids.provider, amount: -cost },
          { accountId: ids.revenue, amount: -(total - cost) },
          { accountId: ids.wallet, amount: total },
        ]),
      });
      await clawbackCashback(trx, t, ids.wallet);
      await reversePoints(trx, t);
      await reverseGiftPoint(trx, t);
      await trx('promo_redemptions').where({ transaction_id: t.id }).update({ status: 'released' });
      await trx('transactions')
        .where({ id: t.id })
        .update({ ...providerFields, status: 'reversed', profit: 0, completed_at: new Date() });
      await event('reversed', 'Reversed by provider — refunded to wallet');
      notify.push({ kind: 'refund', reason: 'The provider reversed this purchase.' });
      return { ...t, status: 'reversed' };
    }

    // Pending: schedule the next requery.
    const attempts = t.requery_attempts + (source === 'requery' ? 1 : 0);
    const tooOld = Date.now() - new Date(t.created_at).getTime() > GIVE_UP_AFTER_MS;
    const delay = REQUERY_BACKOFF_MS[Math.min(attempts, REQUERY_BACKOFF_MS.length - 1)];
    await trx('transactions')
      .where({ id: t.id })
      .update({
        ...providerFields,
        status: 'pending',
        requery_attempts: attempts,
        next_requery_at: new Date(Date.now() + delay),
        needs_review: tooOld,
      });
    if (t.status !== 'pending')
      await event('pending', cls.message || 'Awaiting provider confirmation');
    return { ...t, status: 'pending' };
  });

  if (res)
    await mirrorResponse(db, res, {
      source: source === 'webhook' ? 'webhook' : 'requery',
      transactionId,
    }).catch(() => {});
  if (notify.some((n) => n.kind === 'success')) await afterSuccess(db, transactionId);
  if (notify.length)
    await settleGiftTransaction(db, transactionId).catch((err) =>
      logger.warn({ err: err.message }, 'gift settle failed'),
    );
  // Resellers with a webhook hear about every settled order (success, failure or reversal).
  if (notify.length) await queueTransactionEvent(db, transactionId);
  for (const n of notify)
    await sendOutcome(db, transactionId, n).catch((err) =>
      logger.warn({ err: err.message }, 'purchase notification failed'),
    );
  return result;
}

/** Rewards that follow a delivered order. Failures are logged, never surfaced to the buyer. */
async function afterSuccess(db, transactionId) {
  try {
    await awardCashback(db, transactionId);
    await awardPoints(db, transactionId);
    await awardGiftPoint(db, transactionId);
    const t = await db('transactions').where({ id: transactionId }).first('user_id', 'total');
    await maybeRewardReferral(db, t.user_id, 'first_purchase', Number(t.total));
  } catch (err) {
    logger.error({ err: err.message, transactionId }, 'post-purchase rewards failed');
  }
}

/** Lagos-day spend so far (orders that took money and weren't refunded). */
export async function spentToday(q, userId) {
  const start = lagosDayStart();
  const [{ sum }] = await q('transactions')
    .where({ user_id: userId })
    .whereIn('status', ['processing', 'pending', 'successful'])
    .where('created_at', '>=', start)
    .sum({ sum: 'total' });
  return Number(sum || 0);
}

/** Midnight in Africa/Lagos (UTC+1, no DST) as a Date. */
export function lagosDayStart(now = new Date()) {
  const lagos = new Date(now.getTime() + 3_600_000);
  return new Date(
    Date.UTC(lagos.getUTCFullYear(), lagos.getUTCMonth(), lagos.getUTCDate()) - 3_600_000,
  );
}

/** KYC tier daily limit. Runs inside the purchase transaction (row lock on the user). */
async function checkDailyLimit(trx, user, total) {
  const tiers = await getSetting(trx, 'kyc.tiers');
  const row = await trx('users').where({ id: user.id }).forUpdate().first('kyc_tier');
  const tier = tiers[row.kyc_tier] || tiers[1];
  if (!tier?.dailyLimit) return;
  const spent = await spentToday(trx, user.id);
  if (spent + total > tier.dailyLimit) {
    const left = Math.max(0, tier.dailyLimit - spent);
    throw new HttpError(
      422,
      'DAILY_LIMIT',
      `This would pass your ${tier.label} daily limit of ${formatNaira(tier.dailyLimit)}. You can spend ${formatNaira(left)} more today, or upgrade your verification for a higher limit.`,
      { limit: tier.dailyLimit, spent, tier: row.kyc_tier },
    );
  }
}

async function sendOutcome(db, transactionId, n) {
  const t = await db('transactions as t')
    .join('users as u', 'u.id', 't.user_id')
    .join('services as s', 's.id', 't.service_id')
    .where('t.id', transactionId)
    .first(
      't.*',
      'u.email',
      'u.first_name',
      'u.phone as user_phone',
      's.short_name',
      's.name as service_name',
    );
  const vars = {
    name: t.first_name,
    product: t.short_name || t.service_name,
    beneficiary: t.beneficiary,
    amount: formatNaira(Number(t.total)),
    reference: t.reference,
  };
  // Bulk orders get one summary when the batch finishes, not a message per row.
  if (t.channel === 'bulk') return;
  const link = `/app/transactions/${t.reference}`;
  if (n.kind === 'success') {
    await notify(
      db,
      t.user_id,
      {
        category: 'transactions',
        type: 'purchase_success',
        title: `${vars.product} successful`,
        body: `${vars.amount} for ${t.beneficiary}${n.units ? ` · ${n.units} units` : ''}.${n.token ? ' Your token is on the receipt.' : ''}`,
        link,
      },
      {
        email: { template: 'purchase_success', vars: { ...vars, token: n.token, units: n.units } },
        sms: n.token
          ? {
              category: 'tokens',
              to: t.phone ? `+234${t.phone.slice(1)}` : t.user_phone,
              template: 'purchase_success',
              vars: { ...vars, token: n.token, units: n.units },
            }
          : undefined,
      },
    );
    await checkLowBalance(db, t.user_id);
  } else {
    await notify(
      db,
      t.user_id,
      {
        category: 'transactions',
        type: 'purchase_refunded',
        title: `${vars.product} refunded`,
        body: `Your ${vars.product} purchase for ${t.beneficiary} didn’t go through. ${vars.amount} is back in your wallet.`,
        link,
      },
      { email: { template: 'purchase_refunded', vars: { ...vars, reason: n.reason } } },
    );
  }
}

/** One "low balance" notice each time the wallet drops below the threshold. */
export async function checkLowBalance(db, userId) {
  const { lowBalance } = await getSetting(db, 'notifications.thresholds');
  if (!lowBalance) return;
  const w = await db('wallets').where({ user_id: userId }).first('balance');
  if (!w || Number(w.balance) >= lowBalance) return;
  const last = await db('notifications')
    .where({ user_id: userId, type: 'low_balance' })
    .orderBy('id', 'desc')
    .first('created_at');
  const funded = await db('wallet_fundings')
    .where({ user_id: userId, status: 'successful' })
    .orderBy('id', 'desc')
    .first('updated_at');
  // Already warned, and no funding since: stay quiet.
  if (last && (!funded || new Date(funded.updated_at) < new Date(last.created_at))) return;
  await notify(
    db,
    userId,
    {
      category: 'wallet',
      type: 'low_balance',
      title: 'Your wallet is running low',
      body: `Your balance is ${formatNaira(Number(w.balance))}. Top up so your next purchase goes through.`,
      link: '/app/wallet',
    },
    { email: true },
  );
}

/** Ask VTpass for the latest status of one order and apply it. */
export async function requeryTransaction(db, t, { actorId = null } = {}) {
  if (FINAL.has(t.status) && t.status !== 'successful') return t;
  const client = await vtpass(db);
  let res = null;
  try {
    res = await client.requery(t.request_id);
  } catch (err) {
    if (!(err instanceof ProviderNoResponse)) throw err;
  }
  await applyOutcome(db, t.id, res, { source: 'requery', actorId });
  return db('transactions').where({ id: t.id }).first();
}

/** Cron/scheduler: requery every pending/processing order that is due. */
export async function requeryDue(db, { limit = 50 } = {}) {
  const due = await db('transactions')
    .whereIn('status', ['pending', 'processing'])
    .where('next_requery_at', '<=', new Date())
    .orderBy('next_requery_at')
    .limit(limit);
  const summary = {
    checked: due.length,
    successful: 0,
    failed: 0,
    reversed: 0,
    pending: 0,
    errors: 0,
  };
  for (const t of due) {
    try {
      const after = await requeryTransaction(db, t);
      summary[after.status] = (summary[after.status] || 0) + 1;
    } catch (err) {
      summary.errors += 1;
      logger.warn({ err: err.message, ref: t.reference }, 'requery failed');
    }
  }
  return summary;
}
