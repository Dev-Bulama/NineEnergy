import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { createUser } from '../../auth/users.js';
import { postJournal, systemAccountId } from '../../wallet/ledger.js';

/**
 * Demo customers and order history spread over past days, so admin charts have something
 * to show in development and in review screenshots. Refuses to run in production.
 * Each customer gets a Paystack funding and real ledger journals for every order (purchase,
 * then settlement or refund), backdated, so wallets, the ledger and reports agree.
 * Orders are marked `meta.demo`.
 */
const FIRST = [
  'Ada',
  'Chinedu',
  'Fatima',
  'Ibrahim',
  'Ngozi',
  'Tunde',
  'Aisha',
  'Emeka',
  'Halima',
  'Segun',
  'Zainab',
  'Kelechi',
  'Bisi',
  'Musa',
  'Amaka',
  'Yusuf',
];
const LAST = [
  'Okafor',
  'Bello',
  'Adeyemi',
  'Usman',
  'Eze',
  'Lawal',
  'Okeke',
  'Abubakar',
  'Balogun',
  'Nwosu',
  'Danjuma',
  'Ogunleye',
];
const MIX = [
  // [service code, weight, amounts in kobo, beneficiary]
  ['mtn', 18, [10_000, 20_000, 50_000, 100_000], '08011111111'],
  ['airtel', 8, [10_000, 50_000, 100_000], '08011111111'],
  ['glo', 5, [20_000, 50_000], '08011111111'],
  ['mtn-data', 14, [100_000, 150_000, 300_000], '08011111111'],
  ['ikeja-electric', 22, [200_000, 500_000, 1_000_000, 2_000_000], '1111111111111'],
  ['eko-electric', 8, [300_000, 500_000, 1_500_000], '1111111111111'],
  ['dstv', 9, [790_000, 1_250_000, 2_950_000], '1212121212'],
  ['gotv', 6, [350_000, 640_000], '1212121212'],
  ['waec', 2, [350_000], '08011111111'],
];

function rng(seed) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}

export async function seedDemoActivity(db, { customers = 36, days = 75, seed = 9 } = {}) {
  if (env.isProd) throw new Error('Demo activity is never created in production.');
  const rand = rng(seed);
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const services = await db('services')
    .whereIn(
      'code',
      MIX.map((m) => m[0]),
    )
    .select('id', 'code');
  const byCode = new Map(services.map((s) => [s.code, s.id]));
  const mix = MIX.filter((m) => byCode.has(m[0]));
  if (!mix.length) return { customers: 0, orders: 0 };
  const totalWeight = mix.reduce((s, m) => s + m[1], 0);
  const now = Date.now();
  let orders = 0;
  for (let i = 0; i < customers; i++) {
    const first = pick(FIRST);
    const last = pick(LAST);
    const tag = crypto.randomBytes(3).toString('hex');
    const id = await createUser(db, {
      firstName: first,
      lastName: last,
      email: `${first}.${last}.${tag}@demo.thenineenergy.test`.toLowerCase(),
      phone: `+23480${String(Math.floor(rand() * 1e8)).padStart(8, '0')}`,
      password: crypto.randomBytes(18).toString('base64url'),
      verified: true,
    });
    const joined = new Date(now - Math.floor(rand() * days) * 864e5 - Math.floor(rand() * 864e5));
    await db('users')
      .where({ id })
      .update({ created_at: joined, kyc_tier: rand() < 0.3 ? 2 : 1 });
    const n = 2 + Math.floor(rand() * 10);
    const rows = [];
    for (let k = 0; k < n; k++) {
      let r = rand() * totalWeight;
      const m = mix.find((x) => (r -= x[1]) < 0) || mix[0];
      const amount = pick(m[2]);
      const at = new Date(joined.getTime() + rand() * (now - joined.getTime()));
      const roll = rand();
      const status =
        roll < 0.86 ? 'successful' : roll < 0.93 ? 'failed' : roll < 0.96 ? 'reversed' : 'pending';
      const cost = Math.round(amount * 0.975);
      const ref = `DEMO${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
      rows.push({
        reference: ref,
        request_id: `${ref}R`,
        user_id: id,
        service_id: byCode.get(m[0]),
        beneficiary: m[3],
        amount,
        total: amount,
        cost: status === 'successful' ? cost : null,
        commission: status === 'successful' ? amount - cost : null,
        profit: status === 'successful' ? amount - cost : null,
        status,
        provider_code: status === 'successful' ? '000' : status === 'failed' ? '016' : '099',
        provider_message: status === 'failed' ? 'Transaction failed (demo)' : null,
        channel: rand() < 0.7 ? 'web' : rand() < 0.5 ? 'android' : 'ios',
        meta: JSON.stringify({ demo: true }),
        created_at: at,
        updated_at: at,
        completed_at: status === 'pending' ? null : at,
      });
    }
    rows.sort((a, b) => a.created_at - b.created_at);
    await postDemoMoney(db, id, rows, { joined, leftover: Math.floor(rand() * 40) * 50_000 });
    orders += rows.length;
  }
  return { customers, orders };
}

/** Funding + purchase/settlement/refund journals for one demo customer, backdated. */
async function postDemoMoney(db, userId, rows, { joined, leftover }) {
  // Fund every order up front so no purchase ever overdraws (refunds come back later).
  const amount = rows.reduce((s, r) => s + r.total, 0) + leftover;
  const fundedAt = new Date(joined.getTime() + 60_000);
  await db.transaction(async (trx) => {
    const wallet = await trx('wallets').where({ user_id: userId }).first('id', 'account_id');
    const ids = {
      gateway: await systemAccountId(trx, 'gatewayPaystack'),
      pending: await systemAccountId(trx, 'salesPending'),
      provider: await systemAccountId(trx, 'providerVtpass'),
      revenue: await systemAccountId(trx, 'salesRevenue'),
    };
    const ref = `DEMOF${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const [fid] = await trx('wallet_fundings').insert({
      reference: ref,
      user_id: userId,
      wallet_id: wallet.id,
      channel: 'checkout',
      amount,
      fee: 0,
      gross: amount,
      status: 'successful',
      payment_method: 'card',
      meta: JSON.stringify({ demo: true }),
      paid_at: fundedAt,
      created_at: fundedAt,
      updated_at: fundedAt,
    });
    await postJournal(trx, {
      at: fundedAt,
      type: 'funding',
      description: 'Wallet funding (demo)',
      sourceType: 'wallet_funding',
      sourceId: fid,
      lines: [
        { accountId: ids.gateway, amount: -amount },
        { accountId: wallet.account_id, amount },
      ],
    });
    for (const row of rows) {
      const [tid] = await trx('transactions').insert(row);
      const journal = (type, description, lines) =>
        postJournal(trx, {
          at: row.created_at,
          type,
          description,
          sourceType: 'transaction',
          sourceId: tid,
          lines,
        });
      await journal('purchase', `Purchase ${row.reference}`, [
        { accountId: wallet.account_id, amount: -row.total },
        { accountId: ids.pending, amount: row.total },
      ]);
      if (row.status === 'successful')
        await journal('settlement', `Delivered ${row.reference}`, [
          { accountId: ids.pending, amount: -row.total },
          { accountId: ids.provider, amount: row.cost },
          { accountId: ids.revenue, amount: row.total - row.cost },
        ]);
      else if (row.status !== 'pending')
        await journal('refund', `Refund ${row.reference}`, [
          { accountId: ids.pending, amount: -row.total },
          { accountId: wallet.account_id, amount: row.total },
        ]);
    }
  });
}
