/**
 * Load test for the purchase endpoint (Stage 12). Runs against the e2e server, which talks to
 * the mock VTpass, so it measures our own server and database, never a real provider:
 *   node scripts/e2e-server.mjs &
 *   NODE_ENV=test node scripts/load-purchase.mjs [users=40] [perUser=10]
 *
 * Phases:
 *  1. Sustained: every user buys `perUser` airtime top-ups back to back, all users at once.
 *  2. Retry storm: each user sends the same purchase 5 times at once with one Idempotency-Key.
 *  3. Overdraw: a wallet that covers 5 purchases fires 15 at once.
 * Then checks: ledger balanced, every cached balance equals its ledger sum, no negative
 * balances, one order per idempotency key, and the overdraw wallet bought exactly 5.
 */
import { createCustomer, db } from '../tests/e2e/helpers/db.js';
import { checkLedgerIntegrity } from '../apps/api/src/wallet/ledger.js';

if (process.env.NODE_ENV === 'production') throw new Error('Not for production.');
const base = process.env.E2E_BASE_URL || 'http://127.0.0.1:4100';
const USERS = Number(process.argv[2] || 40);
const PER_USER = Number(process.argv[3] || 10);
const AMOUNT = 10_000; // ₦100

async function login(u) {
  const res = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Client': 'mobile' },
    body: JSON.stringify({ identifier: u.email, password: u.password }),
  });
  const body = await res.json();
  const token = body.tokens?.accessToken;
  if (!token) throw new Error(`login failed: ${JSON.stringify(body).slice(0, 200)}`);
  return token;
}

async function buy(token, key) {
  const t0 = performance.now();
  const res = await fetch(`${base}/api/v1/purchases`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'X-Client': 'mobile',
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
    body: JSON.stringify({
      service: 'mtn',
      beneficiary: '08011111111',
      phone: '08011111111',
      amount: AMOUNT,
      pin: '2580',
    }),
  });
  const body = await res.json().catch(() => ({}));
  return {
    status: res.status,
    ms: performance.now() - t0,
    code: body.error?.code,
    ref: body.transaction?.reference,
  };
}

const pct = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)] : 0;
};
const summary = (name, rs, wallMs) => {
  const ms = rs.map((r) => r.ms);
  const by = {};
  for (const r of rs)
    by[r.status + (r.code ? ` ${r.code}` : '')] =
      (by[r.status + (r.code ? ` ${r.code}` : '')] || 0) + 1;
  return {
    phase: name,
    requests: rs.length,
    seconds: +(wallMs / 1000).toFixed(2),
    perSecond: +(rs.length / (wallMs / 1000)).toFixed(1),
    p50: Math.round(pct(ms, 50)),
    p95: Math.round(pct(ms, 95)),
    p99: Math.round(pct(ms, 99)),
    max: Math.round(Math.max(...ms)),
    statuses: by,
  };
};

console.log(`Setting up ${USERS} customers…`);
const users = [];
for (let i = 0; i < USERS; i++) users.push(await createCustomer({ balance: 50_000_000 }));
const tokens = await Promise.all(users.map(login));

// 1. Sustained
let t0 = performance.now();
const sustained = (
  await Promise.all(
    tokens.map(async (tk) => {
      const out = [];
      for (let i = 0; i < PER_USER; i++) out.push(await buy(tk));
      return out;
    }),
  )
).flat();
const r1 = summary('sustained', sustained, performance.now() - t0);

// 2. Retry storm
t0 = performance.now();
const keys = tokens.map((_, i) => `load-${Date.now()}-${i}`);
const storm = (
  await Promise.all(
    tokens.map((tk, i) => Promise.all(Array.from({ length: 5 }, () => buy(tk, keys[i])))),
  )
).flat();
const r2 = summary('retry storm (5× same key)', storm, performance.now() - t0);

// 3. Overdraw
const fee = 0;
const poor = await createCustomer({ balance: 5 * AMOUNT + fee });
const poorToken = await login(poor);
t0 = performance.now();
const overdraw = await Promise.all(Array.from({ length: 15 }, () => buy(poorToken)));
const r3 = summary('overdraw (15 at once, funds for 5)', overdraw, performance.now() - t0);

// Checks
const ids = users.map((u) => u.id);
const perKey = await db('transactions')
  .whereIn('user_id', ids)
  .whereNotNull('idempotency_key')
  .whereIn('idempotency_key', keys)
  .groupBy('idempotency_key')
  .select('idempotency_key')
  .count({ n: '*' });
const poorBought = await db('transactions')
  .where({ user_id: poor.id })
  .whereIn('status', ['successful', 'pending', 'processing'])
  .count({ n: '*' });
const negative = await db('wallets').where('balance', '<', 0).count({ n: '*' });
const integrity = await checkLedgerIntegrity(db);
const checks = {
  ledgerBalanced: integrity.ok,
  oneOrderPerKey: perKey.length === keys.length && perKey.every((r) => Number(r.n) === 1),
  stormDuplicatesReplayed: storm.filter((r) => r.status === 201 || r.status === 200).length,
  overdrawBought: Number(poorBought[0].n),
  overdrawRefused: overdraw.filter((r) => r.code === 'INSUFFICIENT_FUNDS').length,
  negativeBalances: Number(negative[0].n),
  serverErrors: [...sustained, ...storm, ...overdraw].filter((r) => r.status >= 500).length,
};
console.log(
  JSON.stringify({ users: USERS, perUser: PER_USER, results: [r1, r2, r3], checks }, null, 2),
);
await db.destroy();
const ok =
  checks.ledgerBalanced &&
  checks.oneOrderPerKey &&
  checks.overdrawBought === 5 &&
  checks.negativeBalances === 0 &&
  checks.serverErrors === 0;
process.exit(ok ? 0 : 1);
