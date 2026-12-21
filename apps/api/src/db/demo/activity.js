import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { createUser } from '../../auth/users.js';
import { postJournal, systemAccountId } from '../../wallet/ledger.js';
import { maskRecipient } from '../../messaging/index.js';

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
  const ids = [];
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
    ids.push(id);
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
  await seedDemoEngagement(db, ids, rand);
  return { customers, orders };
}

/** Promotions, support tickets and broadcasts so the admin screens have something to show. */
async function seedDemoEngagement(db, ids, rand) {
  if (!ids.length) return;
  const H = 3_600_000;
  const now = Date.now();
  const at = (hoursAgo) => new Date(now - hoursAgo * H);
  const airtime = await db('service_categories').where({ slug: 'airtime' }).first('id');
  const data = await db('service_categories').where({ slug: 'data' }).first('id');
  await db('promo_codes')
    .insert([
      {
        code: 'WELCOME10',
        description: 'New customers: 10% off the first order',
        value_type: 'percent',
        value: 1000,
        max_discount: 50_000,
        first_purchase_only: true,
      },
      {
        code: 'DATA50',
        description: '₦50 off data bundles over ₦1,000',
        value_type: 'flat',
        value: 5_000,
        min_amount: 100_000,
        category_id: data?.id ?? null,
        usage_limit: 500,
      },
      {
        code: 'DECEMBER',
        description: 'Festive 5% off',
        value_type: 'percent',
        value: 500,
        max_discount: 30_000,
        starts_at: at(-24 * 5),
        ends_at: at(-24 * 20),
      },
      {
        code: 'EASTER',
        description: 'Ended campaign',
        value_type: 'flat',
        value: 10_000,
        ends_at: at(24 * 30),
        is_active: true,
      },
    ])
    .onConflict('code')
    .ignore();
  if (!(await db('cashback_rules').first('id')))
    await db('cashback_rules').insert([
      { name: 'Airtime 1% back', category_id: airtime?.id ?? null, percent_bp: 100, cap: 10_000 },
      { name: 'Weekend 2% (paused)', percent_bp: 200, cap: 20_000, is_active: false },
    ]);
  for (const id of ids.slice(1, 8)) await db('users').where({ id }).update({ referred_by: ids[0] });
  for (const id of ids.slice(9, 12))
    await db('users').where({ id }).update({ referred_by: ids[8] });

  const staff = await db('users as u')
    .join('user_roles as ur', 'ur.user_id', 'u.id')
    .join('roles as r', 'r.id', 'ur.role_id')
    .whereIn('r.name', ['super_admin', 'support'])
    .first('u.id');
  if (!(await db('canned_replies').first('id')))
    await db('canned_replies').insert([
      {
        title: 'Token resent',
        body: 'Thanks for your patience. We’ve resent your token by SMS. It should arrive within a few minutes.',
        created_by: staff?.id ?? null,
      },
      {
        title: 'Refund on the way',
        body: 'The provider couldn’t complete this order, so the full amount has gone back to your wallet.',
        created_by: staff?.id ?? null,
      },
      {
        title: 'Need more details',
        body: 'Could you send the meter number and a screenshot of the error? That helps us check with the provider.',
        created_by: staff?.id ?? null,
      },
    ]);
  const TICKETS = [
    [
      'Token not received after payment',
      'transaction',
      'awaiting_support',
      'high',
      3,
      'I paid for electricity 3 hours ago and still have no token.',
    ],
    [
      'Wallet funded but balance unchanged',
      'wallet',
      'awaiting_support',
      'normal',
      11,
      'I transferred ₦5,000 to my account number this morning.',
    ],
    [
      'Can’t verify my NIN',
      'kyc',
      'awaiting_support',
      'normal',
      1.5,
      'It keeps saying the details don’t match.',
    ],
    [
      'Data bundle not delivered',
      'transaction',
      'awaiting_customer',
      'normal',
      20,
      'Bought 2GB on MTN but nothing came.',
    ],
    [
      'Change my phone number',
      'account',
      'awaiting_support',
      'low',
      30,
      'I have a new line and want to update it.',
    ],
    [
      'DStv renewal failed',
      'transaction',
      'resolved',
      'normal',
      60,
      'My DStv subscription did not renew.',
    ],
    ['Question about cashback', 'other', 'closed', 'low', 200, 'How does cashback work?'],
  ];
  for (const [i, [subject, category, status, priority, hoursAgo, body]] of TICKETS.entries()) {
    const userId = ids[(i * 5) % ids.length];
    const reference = `TKT-${crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 7)}`;
    const [tid] = await db('support_tickets').insert({
      reference,
      user_id: userId,
      subject,
      category,
      status,
      priority,
      assigned_to: status === 'awaiting_support' && i % 2 ? null : (staff?.id ?? null),
      last_message_at: at(hoursAgo),
      created_at: at(hoursAgo + 1),
    });
    await db('ticket_messages').insert({
      ticket_id: tid,
      author_id: userId,
      body,
      created_at: at(hoursAgo + 1),
    });
    if (status !== 'awaiting_support' && staff)
      await db('ticket_messages').insert({
        ticket_id: tid,
        author_id: staff.id,
        from_staff: true,
        body: 'Thanks for reaching out. We’ve checked this with the provider and sorted it.',
        created_at: at(hoursAgo),
      });
  }

  const seg = JSON.stringify({ audience: 'all' });
  const [sentId] = await db('broadcasts').insert({
    title: 'Electricity purchases restored',
    body: 'Ikeja Electric tokens are delivering normally again. Thanks for your patience.',
    kind: 'service',
    segment: seg,
    channels: JSON.stringify({ email: true, sms: false }),
    status: 'sent',
    started_at: at(26),
    sent_at: at(26),
    recipients: ids.length,
    created_by: staff?.id ?? null,
    created_at: at(27),
  });
  await db('broadcasts').insert([
    {
      title: 'Weekend data offer',
      body: 'Use DATA50 for ₦50 off data bundles over ₦1,000 this weekend.',
      kind: 'offer',
      segment: JSON.stringify({ audience: 'active_30d' }),
      channels: JSON.stringify({ email: true, sms: false }),
      status: 'scheduled',
      scheduled_at: at(-30),
      recipients: Math.round(ids.length * 0.6),
      created_by: staff?.id ?? null,
    },
    {
      title: 'We miss you',
      body: 'Top up today and get 1% back on airtime.',
      kind: 'offer',
      segment: JSON.stringify({ audience: 'inactive_30d' }),
      channels: JSON.stringify({ email: false, sms: false }),
      status: 'draft',
      recipients: Math.round(ids.length * 0.3),
      created_by: staff?.id ?? null,
    },
  ]);
  const users = await db('users').whereIn('id', ids).select('email', 'phone');
  const log = users.map((u, i) => ({
    channel: 'email',
    recipient: maskRecipient(u.email),
    template: 'notice',
    status: i === 3 ? 'failed' : 'sent',
    error: i === 3 ? 'EENVELOPE' : null,
    broadcast_id: sentId,
    created_at: at(26),
  }));
  for (let i = 0; i < 24; i++) {
    const u = users[Math.floor(rand() * users.length)];
    const sms = rand() < 0.4;
    log.push({
      channel: sms ? 'sms' : 'email',
      recipient: maskRecipient(sms ? u.phone : u.email),
      template: sms
        ? 'purchase_success'
        : pickOf(rand, ['wallet_funded', 'purchase_success', 'verify_email', 'new_device']),
      status: rand() < 0.08 ? 'failed' : 'sent',
      created_at: at(rand() * 23),
    });
  }
  await db('message_log').insert(log);
}

const pickOf = (rand, a) => a[Math.floor(rand() * a.length)];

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
