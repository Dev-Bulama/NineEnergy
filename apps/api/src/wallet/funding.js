import crypto from 'node:crypto';
import { settleTransfer } from './withdrawals.js';
import { fundingQuote, gatewayFee, formatNaira } from '@nine/shared';
import { env } from '../config/env.js';
import { HttpError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { parseJson } from '../lib/json.js';
import { getSetting } from '../services/settings.js';
import { notify } from '../notifications/index.js';
import { onFunded } from '../promotions/referrals.js';
import { paystack, validSignature } from '../integrations/paystack.js';
import { getIntegration } from '../integrations/store.js';
import { ensureWallet, postJournal, systemAccountId, newReference } from './ledger.js';

async function feeConfig(db) {
  const [bearer, fees, limits] = await Promise.all([
    getSetting(db, 'wallet.feeBearer'),
    getSetting(db, 'wallet.fees'),
    getSetting(db, 'wallet.limits'),
  ]);
  return { bearer, fees, limits };
}

/** What the customer pays to receive `amount` in their wallet by card/bank checkout. */
export async function quote(db, amount) {
  const { bearer, fees, limits } = await feeConfig(db);
  if (!Number.isSafeInteger(amount) || amount < limits.minFunding || amount > limits.maxFunding) {
    throw new HttpError(
      422,
      'AMOUNT_OUT_OF_RANGE',
      `Enter an amount between ${formatNaira(limits.minFunding)} and ${formatNaira(limits.maxFunding)}.`,
      {
        fields: {
          amount: `Between ${formatNaira(limits.minFunding)} and ${formatNaira(limits.maxFunding)}`,
        },
      },
    );
  }
  return { ...fundingQuote(amount, fees.checkout, bearer), bearer };
}

/**
 * Start a checkout funding. Idempotent per (user, Idempotency-Key): repeating the request
 * returns the same funding and payment link instead of charging twice.
 */
/**
 * KYC tier balance cap for card/bank checkout. Bank transfers to a virtual account can't be
 * refused, so they're credited regardless (and reported in admin).
 */
async function checkMaxBalance(db, user, amount) {
  const tiers = await getSetting(db, 'kyc.tiers');
  const row = await db('users').where({ id: user.id }).first('kyc_tier');
  const tier = tiers[row?.kyc_tier] || tiers[1];
  if (tier?.maxBalance == null) return;
  const w = await db('wallets').where({ user_id: user.id }).first('balance');
  const balance = Number(w?.balance || 0);
  if (balance + amount > tier.maxBalance) {
    const room = Math.max(0, tier.maxBalance - balance);
    throw new HttpError(
      422,
      'BALANCE_LIMIT',
      `${tier.label} wallets can hold up to ${formatNaira(tier.maxBalance)}. You can add ${formatNaira(room)} more, or verify your identity for a higher limit.`,
      { fields: { amount: `You can add up to ${formatNaira(room)}` } },
    );
  }
}

export async function initFunding(db, user, { amount }, idempotencyKey) {
  if (idempotencyKey) {
    const prior = await db('wallet_fundings')
      .where({ user_id: user.id, idempotency_key: idempotencyKey })
      .first();
    if (prior) {
      if (Number(prior.amount) !== amount)
        throw new HttpError(
          409,
          'IDEMPOTENCY_CONFLICT',
          'This request key was already used for a different amount.',
        );
      return prior;
    }
  }
  const q = await quote(db, amount);
  await checkMaxBalance(db, user, amount);
  const gateway = await paystack(db);
  const wallet = await ensureWallet(db, user.id);
  if (wallet.status === 'frozen')
    throw new HttpError(423, 'WALLET_FROZEN', 'This wallet is frozen. Contact support.');

  const reference = newReference('FND');
  let id;
  try {
    [id] = await db('wallet_fundings').insert({
      reference,
      user_id: user.id,
      wallet_id: wallet.id,
      amount: q.amount,
      fee: q.fee,
      gross: q.gross,
      idempotency_key: idempotencyKey || null,
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY' && idempotencyKey) {
      return db('wallet_fundings')
        .where({ user_id: user.id, idempotency_key: idempotencyKey })
        .first();
    }
    throw err;
  }
  try {
    const init = await gateway.initialize({
      email: user.email,
      amount: q.gross,
      currency: 'NGN',
      reference,
      callback_url: `${env.APP_URL}/app/wallet/callback`,
      channels: ['card', 'bank', 'ussd', 'bank_transfer'],
      metadata: {
        funding_id: Number(id),
        user: user.public_id,
        amount: q.amount,
        fee: q.fee,
        cancel_action: `${env.APP_URL}/app/wallet`,
      },
    });
    await db('wallet_fundings')
      .where({ id })
      .update({
        status: 'pending',
        authorization_url: init.authorization_url,
        gateway_reference: init.reference || reference,
      });
  } catch (err) {
    await db('wallet_fundings')
      .where({ id })
      .update({ status: 'failed', failure_reason: 'Could not start payment' });
    throw err;
  }
  return db('wallet_fundings').where({ id }).first();
}

/**
 * Credit a funding exactly once, after checking what the gateway says was paid.
 * Called from the webhook, the callback verify and the reconciliation job.
 * @param {object} tx  Paystack transaction object (verify response / charge.success data)
 */
export async function settleFunding(db, reference, tx) {
  const outcome = await db.transaction(async (trx) => {
    const f = await trx('wallet_fundings').where({ reference }).forUpdate().first();
    if (!f) return { status: 'unknown' };
    if (f.status === 'successful') return { status: 'already', funding: f };

    if (tx.status !== 'success') {
      const status =
        tx.status === 'abandoned' ? 'abandoned' : tx.status === 'failed' ? 'failed' : f.status;
      if (status !== f.status)
        await trx('wallet_fundings')
          .where({ id: f.id })
          .update({ status, failure_reason: tx.gateway_response?.slice(0, 255) || null });
      return { status, funding: f };
    }
    const paid = Number(tx.amount);
    if (
      tx.currency !== 'NGN' ||
      paid !== Number(f.gross) ||
      (tx.reference && tx.reference !== f.reference)
    ) {
      await trx('wallet_fundings')
        .where({ id: f.id })
        .update({
          status: 'review',
          failure_reason: `Amount/currency mismatch: paid ${paid} ${tx.currency}, expected ${f.gross} NGN`,
        });
      logger.error(
        { reference, paid, expected: f.gross },
        'funding amount mismatch — held for review',
      );
      return { status: 'review', funding: f };
    }

    const wallet = await trx('wallets').where({ id: f.wallet_id }).first('account_id');
    const lines = [
      { accountId: await systemAccountId(trx, 'gatewayPaystack'), amount: -Number(f.gross) },
      { accountId: wallet.account_id, amount: Number(f.amount) },
    ];
    if (Number(f.fee) > 0)
      lines.push({ accountId: await systemAccountId(trx, 'feeIncome'), amount: Number(f.fee) });
    await postJournal(trx, {
      type: 'funding',
      description: `Wallet funding ${f.reference}`,
      sourceType: 'wallet_funding',
      sourceId: f.id,
      lines,
    });
    await trx('wallet_fundings')
      .where({ id: f.id })
      .update({
        status: 'successful',
        paid_at: tx.paid_at ? new Date(tx.paid_at) : trx.fn.now(),
        payment_method: tx.channel?.slice(0, 40) || null,
        gateway_reference:
          String(tx.id || f.gateway_reference || '').slice(0, 100) || f.gateway_reference,
        failure_reason: null,
      });
    return { status: 'successful', funding: f };
  });

  if (outcome.status === 'successful') notifyFunded(db, outcome.funding).catch(() => {});
  return outcome;
}

async function notifyFunded(db, funding) {
  const user = await db('users').where({ id: funding.user_id }).first('first_name');
  const wallet = await db('wallets').where({ id: funding.wallet_id }).first('balance');
  const vars = {
    name: user.first_name,
    amount: formatNaira(Number(funding.amount)),
    balance: formatNaira(Number(wallet.balance)),
    reference: funding.reference,
  };
  await notify(
    db,
    funding.user_id,
    {
      category: 'wallet',
      type: 'wallet_funded',
      title: `${vars.amount} added to your wallet`,
      body: `New balance ${vars.balance}. Reference ${funding.reference}.`,
      link: '/app/wallet',
    },
    { email: { template: 'wallet_funded', vars } },
  );
  await onFunded(db, funding);
}

/** Ask the gateway for the final state of a funding (callback page + reconciliation). */
export async function verifyFunding(db, funding) {
  if (['successful', 'review'].includes(funding.status)) return { status: funding.status };
  const gateway = await paystack(db);
  const tx = await gateway.verify(funding.reference);
  return settleFunding(db, funding.reference, tx);
}

// ── Dedicated virtual accounts ──────────────────────────────────────────────

export async function getOrCreateVirtualAccount(db, user) {
  const existing = await db('virtual_accounts')
    .where({ user_id: user.id, status: 'active' })
    .first();
  if (existing) return existing;
  const cfg = await getSetting(db, 'wallet.virtualAccounts');
  if (!cfg.enabled)
    throw new HttpError(
      503,
      'VIRTUAL_ACCOUNTS_DISABLED',
      'Bank transfer accounts aren’t available right now.',
    );
  const gateway = await paystack(db);
  const customer = await gateway.createCustomer({
    email: user.email,
    first_name: user.first_name,
    last_name: user.last_name,
    phone: user.phone,
  });
  const acct = await gateway.createDedicatedAccount({
    customer: customer.customer_code,
    // Paystack's test mode only issues accounts at its pretend "test-bank".
    preferred_bank: gateway.secretKey.startsWith('sk_test_') ? 'test-bank' : cfg.preferredBank,
  });
  await db('virtual_accounts')
    .insert({
      user_id: user.id,
      customer_code: customer.customer_code,
      provider_account_id: String(acct.id ?? ''),
      account_number: acct.account_number,
      account_name: acct.account_name,
      bank_name: acct.bank?.name || 'Bank',
      bank_slug: acct.bank?.slug || null,
    })
    .onConflict(['provider', 'account_number'])
    .ignore();
  return db('virtual_accounts').where({ user_id: user.id, status: 'active' }).first();
}

/** A transfer into a user's dedicated account: record a funding, then settle it. */
async function creditVirtualAccountTransfer(db, tx) {
  const va = await db('virtual_accounts')
    .where({ customer_code: tx.customer?.customer_code, status: 'active' })
    .first();
  if (!va) return { status: 'unknown_account' };
  const reference = `VA-${String(tx.reference).slice(0, 56)}`;
  const received = Number(tx.amount);
  const { bearer, fees } = await feeConfig(db);
  const fee =
    bearer === 'customer' ? Math.min(gatewayFee(received, fees.virtual_account), received - 1) : 0;
  const wallet = await ensureWallet(db, va.user_id);
  await db('wallet_fundings')
    .insert({
      reference,
      user_id: va.user_id,
      wallet_id: wallet.id,
      channel: 'virtual_account',
      amount: received - fee,
      fee,
      gross: received,
      status: 'pending',
      gateway_reference: String(tx.id ?? tx.reference).slice(0, 100),
      meta: JSON.stringify({
        sender: tx.authorization?.sender_name || null,
        bank: tx.authorization?.sender_bank || null,
      }),
    })
    .onConflict('reference')
    .ignore();
  return settleFunding(db, reference, { ...tx, reference });
}

// ── Webhooks ────────────────────────────────────────────────────────────────

/**
 * Handle a Paystack webhook. Stores every delivery (raw), rejects bad signatures, ignores
 * replays (same body twice), and settles fundings idempotently.
 * @returns {Promise<{ httpStatus:number, status:string }>}
 */
export async function handlePaystackWebhook(db, { rawBody, signature, ip }) {
  const cfg = await getIntegration(db, 'paystack');
  const valid = validSignature(rawBody, signature, cfg.secrets.secretKey);
  const payload = parseJson(rawBody.toString('utf8'), {});
  const dedupeKey = crypto.createHash('sha256').update(rawBody).digest('hex');

  const allow = await getSetting(db, 'payments.webhookIpAllowlist');
  const ipAllowed = !env.isProd || !allow?.length || allow.includes(ip);

  let eventId;
  try {
    [eventId] = await db('payment_gateway_events').insert({
      gateway: 'paystack',
      event: String(payload.event || 'unknown').slice(0, 80),
      // Only authentic deliveries take part in replay de-duplication; otherwise a forged
      // request with a copied body could block the genuine webhook.
      dedupe_key: valid && ipAllowed ? dedupeKey : null,
      reference: payload.data?.reference ? String(payload.data.reference).slice(0, 100) : null,
      signature_valid: valid,
      payload: rawBody.toString('utf8').slice(0, 65_000),
      ip,
      status: valid && ipAllowed ? 'received' : 'ignored',
      error: !valid ? 'bad signature' : !ipAllowed ? 'ip not allowed' : null,
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return { httpStatus: 200, status: 'duplicate' };
    throw err;
  }
  if (!valid) return { httpStatus: 401, status: 'bad_signature' };
  if (!ipAllowed) return { httpStatus: 403, status: 'ip_not_allowed' };

  try {
    let result = { status: 'ignored' };
    if (payload.event === 'charge.success') {
      const tx = payload.data;
      const isTransferIn =
        tx.channel === 'dedicated_nuban' || tx.authorization?.channel === 'dedicated_nuban';
      result = isTransferIn
        ? await creditVirtualAccountTransfer(db, tx)
        : await settleFunding(db, tx.reference, tx);
    } else if (/^transfer\.(success|failed|reversed)$/.test(payload.event)) {
      // Withdrawals sent with Paystack Transfer.
      result = await settleTransfer(
        db,
        payload.data?.reference,
        payload.event === 'transfer.success' ? 'success' : 'failed',
      );
    }
    await db('payment_gateway_events')
      .where({ id: eventId })
      .update({
        status:
          result.status === 'ignored' || result.status === 'unknown' ? 'ignored' : 'processed',
        processed_at: db.fn.now(),
        error: result.status === 'unknown' ? 'unknown reference' : null,
      });
    return { httpStatus: 200, status: result.status };
  } catch (err) {
    await db('payment_gateway_events')
      .where({ id: eventId })
      .update({ status: 'failed', error: String(err.message).slice(0, 255) });
    throw err;
  }
}

/** Cron: re-verify fundings still pending after 10 minutes (missed webhooks). */
export async function reconcilePendingFundings(db, { olderThanMinutes = 10, limit = 50 } = {}) {
  const rows = await db('wallet_fundings')
    .where({ status: 'pending', channel: 'checkout' })
    .where('created_at', '<', new Date(Date.now() - olderThanMinutes * 60_000))
    .orderBy('id')
    .limit(limit);
  const summary = {
    checked: rows.length,
    successful: 0,
    failed: 0,
    abandoned: 0,
    still_pending: 0,
    errors: 0,
  };
  for (const f of rows) {
    try {
      const r = await verifyFunding(db, f);
      if (r.status in summary) summary[r.status] += 1;
      else summary.still_pending += 1;
    } catch {
      summary.errors += 1;
    }
  }
  // Give up on checkouts nobody completed within 24h.
  await db('wallet_fundings')
    .where({ status: 'pending', channel: 'checkout' })
    .where('created_at', '<', new Date(Date.now() - 24 * 36e5))
    .update({ status: 'abandoned', failure_reason: 'Not completed within 24 hours' });
  return summary;
}
