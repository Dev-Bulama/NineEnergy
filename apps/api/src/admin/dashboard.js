import { resolvePeriod, lagosDay, pctChange } from './period.js';
import { overview as vtpassOverview } from '../vtpass/reconcile.js';
import { paystack } from '../integrations/paystack.js';
import { getIntegration } from '../integrations/store.js';
import { logger } from '../lib/logger.js';
import { fundingFees } from './wallets.js';

const SUCCESS = 'successful';

/** Users who hold no staff role (customers, agents, resellers). */
export function customersQuery(db) {
  return db('users as u')
    .whereNot('u.status', 'deleted')
    .whereNotExists(
      db('user_roles as ur')
        .join('roles as r', 'r.id', 'ur.role_id')
        .whereRaw('ur.user_id = u.id')
        .where('r.is_staff', true)
        .select(db.raw('1')),
    );
}

async function txnTotals(db, startAt, endAt) {
  const [r] = await db('transactions')
    .where('created_at', '>=', startAt)
    .where('created_at', '<', endAt)
    .select(
      db.raw('COUNT(*) AS n'),
      db.raw(`SUM(status = '${SUCCESS}') AS ok`),
      db.raw(`SUM(status IN ('failed','reversed')) AS bad`),
      db.raw(`SUM(CASE WHEN status = '${SUCCESS}' THEN total ELSE 0 END) AS revenue`),
      db.raw(`SUM(CASE WHEN status = '${SUCCESS}' THEN COALESCE(profit, 0) ELSE 0 END) AS profit`),
    );
  const ok = Number(r.ok || 0);
  const bad = Number(r.bad || 0);
  return {
    count: Number(r.n || 0),
    revenue: Number(r.revenue || 0),
    profit: Number(r.profit || 0),
    // Pending orders aren't counted either way until they settle.
    successRate: ok + bad ? Math.round((ok / (ok + bad)) * 1000) / 10 : null,
  };
}

async function dailySeries(db, p) {
  const rows = await db('transactions')
    .where('created_at', '>=', p.startAt)
    .where('created_at', '<', p.endAt)
    .groupByRaw(lagosDay('created_at'))
    .select(
      db.raw(`${lagosDay('created_at')} AS day`),
      db.raw('COUNT(*) AS n'),
      db.raw(`SUM(status = '${SUCCESS}') AS ok`),
      db.raw(`SUM(status IN ('failed','reversed')) AS bad`),
      db.raw(`SUM(CASE WHEN status = '${SUCCESS}' THEN total ELSE 0 END) AS revenue`),
      db.raw(`SUM(CASE WHEN status = '${SUCCESS}' THEN COALESCE(profit, 0) ELSE 0 END) AS profit`),
    );
  const users = await customersQuery(db)
    .where('u.created_at', '>=', p.startAt)
    .where('u.created_at', '<', p.endAt)
    .groupByRaw(lagosDay('u.created_at'))
    .select(db.raw(`${lagosDay('u.created_at')} AS day`), db.raw('COUNT(*) AS n'));
  const key = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
  const byDay = new Map(rows.map((r) => [key(r.day), r]));
  const usersByDay = new Map(users.map((r) => [key(r.day), Number(r.n)]));
  return p.dayList.map((day) => {
    const r = byDay.get(day);
    const ok = Number(r?.ok || 0);
    const bad = Number(r?.bad || 0);
    return {
      day,
      transactions: Number(r?.n || 0),
      revenue: Number(r?.revenue || 0),
      profit: Number(r?.profit || 0),
      successRate: ok + bad ? Math.round((ok / (ok + bad)) * 1000) / 10 : null,
      newUsers: usersByDay.get(day) || 0,
    };
  });
}

async function salesByCategory(db, startAt, endAt) {
  const rows = await db('transactions as t')
    .join('services as s', 's.id', 't.service_id')
    .join('service_categories as c', 'c.id', 's.category_id')
    .where('t.status', SUCCESS)
    .where('t.created_at', '>=', startAt)
    .where('t.created_at', '<', endAt)
    .groupBy('c.id', 'c.slug', 'c.name')
    .select('c.slug', 'c.name', db.raw('SUM(t.total) AS revenue'), db.raw('COUNT(*) AS n'));
  return rows.map((r) => ({
    slug: r.slug,
    name: r.name,
    revenue: Number(r.revenue || 0),
    count: Number(r.n),
  }));
}

/** Pending/failed items an operator should look at now. */
export async function alerts(db) {
  const count = async (q) => Number((await q.count({ n: '*' }))[0].n);
  const tenMinAgo = new Date(Date.now() - 10 * 60_000);
  const dayAgo = new Date(Date.now() - 864e5);
  return {
    stuckTransactions: await count(
      db('transactions')
        .whereIn('status', ['pending', 'processing'])
        .where('created_at', '<', tenMinAgo),
    ),
    needsReview: await count(db('transactions').where({ needs_review: true })),
    failedToday: await count(
      db('transactions')
        .whereIn('status', ['failed', 'reversed'])
        .where('created_at', '>=', dayAgo),
    ),
    refundRequests: await count(db('refund_requests').where({ status: 'pending' })),
    walletAdjustments: await count(db('manual_adjustments').where({ status: 'pending' })),
    tickets: await count(db('support_tickets').whereIn('status', ['open', 'awaiting_support'])),
    deletionRequests: await count(db('account_deletion_requests').where({ status: 'pending' })),
    fundingsInReview: await count(db('wallet_fundings').where({ status: 'review' })),
  };
}

export async function recentTransactions(db, limit = 8) {
  const rows = await db('transactions as t')
    .join('users as u', 'u.id', 't.user_id')
    .join('services as s', 's.id', 't.service_id')
    .join('service_categories as c', 'c.id', 's.category_id')
    .orderBy('t.created_at', 'desc')
    .orderBy('t.id', 'desc')
    .limit(limit)
    .select(
      't.reference',
      't.total',
      't.status',
      't.created_at',
      's.short_name',
      's.name as service_name',
      'c.slug as category',
      'c.icon as category_icon',
      'u.public_id as user_id',
      'u.first_name',
      'u.last_name',
    );
  return rows.map((r) => ({
    reference: r.reference,
    total: Number(r.total),
    status: r.status,
    createdAt: r.created_at,
    service: { name: r.short_name || r.service_name, category: r.category, icon: r.category_icon },
    user: { id: r.user_id, name: `${r.first_name} ${r.last_name}` },
  }));
}

/** Everything the admin dashboard (mockup 08) needs for one period. */
export async function dashboard(db, query) {
  const p = resolvePeriod(query);
  const [cur, prev, series, catNow, catPrev] = await Promise.all([
    txnTotals(db, p.startAt, p.endAt),
    txnTotals(db, p.prev.startAt, p.prev.endAt),
    dailySeries(db, p),
    salesByCategory(db, p.startAt, p.endAt),
    salesByCategory(db, p.prev.startAt, p.prev.endAt),
  ]);
  const usersAt = async (at) =>
    Number((await customersQuery(db).where('u.created_at', '<', at).count({ n: '*' }))[0].n);
  const [usersEnd, usersStart, usersPrevStart] = await Promise.all([
    usersAt(p.endAt),
    usersAt(p.startAt),
    usersAt(p.prev.startAt),
  ]);
  // Running total of customers per day, for the users sparkline.
  let running = usersStart;
  const usersSeries = series.map((d) => (running += d.newUsers));

  // Sales overview: top 5 categories by current revenue, the rest as "Others".
  const prevBySlug = new Map(catPrev.map((c) => [c.slug, c]));
  const all = [...catNow].sort((a, b) => b.revenue - a.revenue);
  for (const c of catPrev)
    if (!all.some((x) => x.slug === c.slug)) all.push({ ...c, revenue: 0, count: 0 });
  const top = all.slice(0, 5);
  const rest = all.slice(5);
  const sales = top.map((c) => ({
    slug: c.slug,
    name: c.name,
    current: c.revenue,
    previous: prevBySlug.get(c.slug)?.revenue || 0,
  }));
  if (rest.length)
    sales.push({
      slug: 'others',
      name: 'Others',
      current: rest.reduce((s, c) => s + c.revenue, 0),
      previous: rest.reduce((s, c) => s + (prevBySlug.get(c.slug)?.revenue || 0), 0),
    });
  const distribution = sales
    .filter((s) => s.current > 0)
    .map((s) => ({
      slug: s.slug,
      name: s.name,
      revenue: s.current,
      share: cur.revenue ? Math.round((s.current / cur.revenue) * 1000) / 10 : 0,
    }));

  return {
    period: {
      from: p.from,
      to: p.to,
      days: p.days,
      previous: { from: p.prev.from, to: p.prev.to },
    },
    stats: {
      users: {
        value: usersEnd,
        new: usersEnd - usersStart,
        // Growth this period vs growth last period.
        change: pctChange(usersEnd - usersStart, usersStart - usersPrevStart),
        trend: usersSeries,
      },
      transactions: {
        value: cur.count,
        change: pctChange(cur.count, prev.count),
        trend: series.map((d) => d.transactions),
      },
      revenue: {
        value: cur.revenue,
        change: pctChange(cur.revenue, prev.revenue),
        trend: series.map((d) => d.revenue),
      },
      profit: {
        value: cur.profit,
        change: pctChange(cur.profit, prev.profit),
        trend: series.map((d) => d.profit),
      },
      successRate: {
        value: cur.successRate,
        // Percentage points, not %.
        change:
          cur.successRate != null && prev.successRate != null
            ? Math.round((cur.successRate - prev.successRate) * 10) / 10
            : null,
        trend: series.map((d) => d.successRate ?? 0),
      },
    },
    series,
    sales,
    distribution,
    recent: await recentTransactions(db),
    alerts: await alerts(db),
  };
}

/** Provider balances. Slow (network), so the dashboard loads them separately. */
export async function balances(db, { refresh = false } = {}) {
  const out = {};
  const vt = await vtpassOverview(db, { refresh }).catch((err) => ({ error: err.message }));
  out.vtpass = {
    balance: vt.balance ?? null,
    refreshedAt: vt.refreshedAt || null,
    error: vt.error || null,
    floatWarning: Boolean(vt.floatWarning),
    floatCoverage: vt.floatCoverage ?? null,
  };
  // From our own database, so it shows even when VTpass can't be reached.
  const [w] = await db('wallets').select(
    db.raw('COALESCE(SUM(balance), 0) as total'),
    db.raw('COUNT(*) as n'),
    db.raw('COALESCE(SUM(balance > 0), 0) as funded'),
  );
  out.wallets = { total: Number(w.total), count: Number(w.n), funded: Number(w.funded) };
  out.fees = await fundingFees(db);
  const ps = await getIntegration(db, 'paystack');
  if (ps.enabled && ps.secrets.secretKey) {
    try {
      const rows = await (await paystack(db)).balance();
      const ngn = (rows || []).find((r) => r.currency === 'NGN');
      out.paystack = { balance: ngn ? Number(ngn.balance) : null, mode: ps.mode, error: null };
    } catch (err) {
      logger.warn({ err: err.message }, 'paystack balance failed');
      out.paystack = { balance: null, mode: ps.mode, error: 'Couldn’t reach Paystack.' };
    }
  } else out.paystack = { balance: null, mode: null, error: 'Not connected' };
  return out;
}
