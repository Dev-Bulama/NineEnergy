import { formatNaira } from '@nine/shared';
import { HttpError } from '../lib/errors.js';
import { resolvePeriod, lagosDay } from './period.js';
import { customersQuery } from './dashboard.js';

/**
 * Admin › Reports. Every report returns the same shape (summary figures + tables), so the
 * screen, CSV, Excel and PDF exports all come from one definition. Periods are Lagos days.
 * Money is kobo throughout; "profit" is what we keep after the provider's cost.
 */

const SUCCESS = 'successful';
const num = (v) => Number(v || 0);
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);

export const REPORTS = {
  sales: 'Sales',
  profit: 'Profit',
  'top-users': 'Top customers',
  failures: 'Failed transactions',
  funding: 'Wallet funding',
  referrals: 'Referrals',
};

/** SQL for the bucket label of a Lagos day: the day, its Monday, or its month. */
function bucket(col, groupBy) {
  const day = lagosDay(col);
  if (groupBy === 'week')
    return `DATE_FORMAT(DATE_SUB(${day}, INTERVAL WEEKDAY(${day}) DAY), '%Y-%m-%d')`;
  if (groupBy === 'month') return `DATE_FORMAT(${day}, '%Y-%m')`;
  return `DATE_FORMAT(${day}, '%Y-%m-%d')`;
}

/** Every bucket in the period, so gaps show as zero. */
function bucketList(p, groupBy) {
  const out = [];
  for (const d of p.dayList) {
    let k = d;
    if (groupBy === 'month') k = d.slice(0, 7);
    if (groupBy === 'week') {
      const dt = new Date(`${d}T00:00:00Z`);
      dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7));
      k = dt.toISOString().slice(0, 10);
    }
    if (out[out.length - 1] !== k) out.push(k);
  }
  return out;
}

const inPeriod = (q, col, p) => q.where(col, '>=', p.startAt).where(col, '<', p.endAt);

const sum = (rows, key) => rows.reduce((s, r) => s + num(r[key]), 0);

async function sales(db, p, groupBy) {
  const agg = (q) =>
    q.select(
      db.raw('COUNT(*) AS attempts'),
      db.raw(`SUM(t.status = '${SUCCESS}') AS orders`),
      db.raw(`SUM(CASE WHEN t.status = '${SUCCESS}' THEN t.total ELSE 0 END) AS revenue`),
      db.raw(
        `SUM(CASE WHEN t.status = '${SUCCESS}' THEN COALESCE(t.profit,0) ELSE 0 END) AS profit`,
      ),
      db.raw(`SUM(t.status IN ('failed','reversed')) AS failed`),
    );
  const trend = await agg(
    inPeriod(db('transactions as t'), 't.created_at', p)
      .groupByRaw(bucket('t.created_at', groupBy))
      .select(db.raw(`${bucket('t.created_at', groupBy)} AS period`)),
  );
  const byKey = Object.fromEntries(trend.map((r) => [r.period, r]));
  const trendRows = bucketList(p, groupBy).map((k) => ({
    period: k,
    orders: num(byKey[k]?.orders),
    revenue: num(byKey[k]?.revenue),
    profit: num(byKey[k]?.profit),
    failed: num(byKey[k]?.failed),
  }));
  const services = await agg(
    inPeriod(db('transactions as t'), 't.created_at', p)
      .join('services as s', 's.id', 't.service_id')
      .join('service_categories as c', 'c.id', 's.category_id')
      .groupBy('s.id', 's.name', 'c.name')
      .select('s.name as service', 'c.name as category'),
  );
  const svcRows = services
    .map((r) => ({
      service: r.service,
      category: r.category,
      orders: num(r.orders),
      revenue: num(r.revenue),
      profit: num(r.profit),
      successRate: pct(num(r.orders), num(r.attempts)),
    }))
    .sort((a, b) => b.revenue - a.revenue);
  const revenue = sum(trendRows, 'revenue');
  const orders = sum(trendRows, 'orders');
  return {
    summary: [
      { label: 'Revenue', value: revenue, type: 'money' },
      { label: 'Orders', value: orders, type: 'int' },
      { label: 'Average order', value: orders ? Math.round(revenue / orders) : 0, type: 'money' },
      { label: 'Profit', value: sum(trendRows, 'profit'), type: 'money' },
    ],
    chart: { kind: 'line', x: 'period', series: [{ key: 'revenue', label: 'Revenue' }] },
    sections: [
      {
        key: 'trend',
        heading: `Sales by ${groupBy}`,
        columns: [
          {
            key: 'period',
            label: groupBy === 'week' ? 'Week of' : groupBy === 'month' ? 'Month' : 'Day',
            type: 'text',
          },
          { key: 'orders', label: 'Orders', type: 'int' },
          { key: 'revenue', label: 'Revenue', type: 'money' },
          { key: 'profit', label: 'Profit', type: 'money' },
          { key: 'failed', label: 'Failed', type: 'int' },
        ],
        rows: trendRows,
        totals: {
          period: 'Total',
          orders,
          revenue,
          profit: sum(trendRows, 'profit'),
          failed: sum(trendRows, 'failed'),
        },
      },
      {
        key: 'services',
        heading: 'Sales by service',
        columns: [
          { key: 'service', label: 'Service', type: 'text' },
          { key: 'category', label: 'Category', type: 'text' },
          { key: 'orders', label: 'Orders', type: 'int' },
          { key: 'revenue', label: 'Revenue', type: 'money' },
          { key: 'profit', label: 'Profit', type: 'money' },
          { key: 'successRate', label: 'Success rate', type: 'pct' },
        ],
        rows: svcRows,
      },
    ],
  };
}

async function profit(db, p) {
  const rows = await inPeriod(db('transactions as t'), 't.created_at', p)
    .where('t.status', SUCCESS)
    .join('services as s', 's.id', 't.service_id')
    .join('service_categories as c', 'c.id', 's.category_id')
    .groupBy('c.id', 'c.name')
    .select(
      'c.name as category',
      db.raw('COUNT(*) AS orders'),
      db.raw('SUM(t.total) AS revenue'),
      db.raw('SUM(COALESCE(t.cost,0)) AS cost'),
      db.raw('SUM(COALESCE(t.profit,0)) AS profit'),
      db.raw('SUM(t.promo_discount) AS discounts'),
      db.raw('SUM(t.cashback) AS cashback'),
    );
  const [ref] = await inPeriod(db('referral_rewards'), 'created_at', p)
    .where('status', 'credited')
    .select(db.raw('SUM(referrer_amount + referee_amount) AS paid'));
  const [fees] = await inPeriod(db('wallet_fundings'), 'created_at', p)
    .where('status', SUCCESS)
    .select(db.raw('SUM(fee) AS fees'));
  const out = rows
    .map((r) => ({
      category: r.category,
      orders: num(r.orders),
      revenue: num(r.revenue),
      cost: num(r.cost),
      profit: num(r.profit),
      margin: pct(num(r.profit), num(r.revenue)),
      discounts: num(r.discounts),
      cashback: num(r.cashback),
      net: num(r.profit) - num(r.cashback),
    }))
    .sort((a, b) => b.profit - a.profit);
  const gross = sum(out, 'profit');
  const cashback = sum(out, 'cashback');
  const referrals = num(ref?.paid);
  return {
    summary: [
      { label: 'Gross profit', value: gross, type: 'money' },
      { label: 'Cashback paid', value: cashback, type: 'money' },
      { label: 'Referral bonuses', value: referrals, type: 'money' },
      { label: 'Net after promotions', value: gross - cashback - referrals, type: 'money' },
    ],
    chart: { kind: 'bar', x: 'category', series: [{ key: 'profit', label: 'Profit' }] },
    notes: [
      'Revenue is what customers paid after promo discounts. Cost is what VTpass charged.',
      `Funding fees collected from customers: ${formatNaira(num(fees?.fees))} (passed to the gateway when customers bear fees).`,
    ],
    sections: [
      {
        key: 'categories',
        heading: 'Profit by category',
        columns: [
          { key: 'category', label: 'Category', type: 'text' },
          { key: 'orders', label: 'Orders', type: 'int' },
          { key: 'revenue', label: 'Revenue', type: 'money' },
          { key: 'cost', label: 'Cost', type: 'money' },
          { key: 'profit', label: 'Profit', type: 'money' },
          { key: 'margin', label: 'Margin', type: 'pct' },
          { key: 'discounts', label: 'Promo discounts', type: 'money' },
          { key: 'cashback', label: 'Cashback', type: 'money' },
          { key: 'net', label: 'Net', type: 'money' },
        ],
        rows: out,
        totals: {
          category: 'Total',
          orders: sum(out, 'orders'),
          revenue: sum(out, 'revenue'),
          cost: sum(out, 'cost'),
          profit: gross,
          margin: pct(gross, sum(out, 'revenue')),
          discounts: sum(out, 'discounts'),
          cashback,
          net: gross - cashback,
        },
      },
    ],
  };
}

async function topUsers(db, p) {
  const rows = await inPeriod(
    customersQuery(db).join('transactions as t', 't.user_id', 'u.id'),
    't.created_at',
    p,
  )
    .where('t.status', SUCCESS)
    .groupBy('u.id', 'u.public_id', 'u.first_name', 'u.last_name', 'u.email')
    .select(
      'u.public_id',
      'u.first_name',
      'u.last_name',
      'u.email',
      db.raw('COUNT(*) AS orders'),
      db.raw('SUM(t.total) AS spent'),
      db.raw('SUM(COALESCE(t.profit,0)) AS profit'),
      db.raw('MAX(t.created_at) AS last_at'),
    )
    .orderBy('spent', 'desc')
    .limit(50);
  const out = rows.map((r, i) => ({
    rank: i + 1,
    id: r.public_id,
    name: `${r.first_name} ${r.last_name}`,
    email: r.email,
    orders: num(r.orders),
    spent: num(r.spent),
    profit: num(r.profit),
    lastPurchase: r.last_at,
  }));
  return {
    summary: [
      { label: 'Customers who bought', value: out.length, type: 'int', hint: 'Top 50 shown' },
      { label: 'Spent by the top 10', value: sum(out.slice(0, 10), 'spent'), type: 'money' },
    ],
    sections: [
      {
        key: 'customers',
        heading: 'Top customers by spend',
        columns: [
          { key: 'rank', label: '#', type: 'int' },
          { key: 'name', label: 'Customer', type: 'text', link: 'user' },
          { key: 'email', label: 'Email', type: 'text' },
          { key: 'orders', label: 'Orders', type: 'int' },
          { key: 'spent', label: 'Spent', type: 'money' },
          { key: 'profit', label: 'Profit', type: 'money' },
          { key: 'lastPurchase', label: 'Last purchase', type: 'datetime' },
        ],
        rows: out,
      },
    ],
  };
}

async function failures(db, p) {
  const bySvc = await inPeriod(db('transactions as t'), 't.created_at', p)
    .join('services as s', 's.id', 't.service_id')
    .groupBy('s.id', 's.name')
    .select(
      's.name as service',
      db.raw('COUNT(*) AS attempts'),
      db.raw(`SUM(t.status = 'failed') AS failed`),
      db.raw(`SUM(t.status = 'reversed') AS reversed`),
      db.raw(`SUM(CASE WHEN t.status IN ('failed','reversed') THEN t.total ELSE 0 END) AS value`),
    );
  const svcRows = bySvc
    .map((r) => ({
      service: r.service,
      attempts: num(r.attempts),
      failed: num(r.failed),
      reversed: num(r.reversed),
      rate: pct(num(r.failed) + num(r.reversed), num(r.attempts)),
      value: num(r.value),
    }))
    .filter((r) => r.failed + r.reversed > 0)
    .sort((a, b) => b.failed + b.reversed - (a.failed + a.reversed));
  const reasons = await inPeriod(db('transactions as t'), 't.created_at', p)
    .whereIn('t.status', ['failed', 'reversed'])
    .groupByRaw("COALESCE(NULLIF(t.provider_message, ''), 'No reason given'), t.provider_code")
    .select(
      db.raw("COALESCE(NULLIF(t.provider_message, ''), 'No reason given') AS reason"),
      't.provider_code as code',
      db.raw('COUNT(*) AS n'),
    )
    .orderBy('n', 'desc')
    .limit(20);
  const [all] = await inPeriod(db('transactions'), 'created_at', p).select(
    db.raw('COUNT(*) AS n'),
    db.raw(`SUM(status IN ('failed','reversed')) AS bad`),
  );
  const bad = num(all?.bad);
  return {
    summary: [
      { label: 'Failed or reversed', value: bad, type: 'int' },
      { label: 'Failure rate', value: pct(bad, num(all?.n)), type: 'pct' },
      { label: 'Value refunded', value: sum(svcRows, 'value'), type: 'money' },
    ],
    notes: ['Failed and reversed purchases are refunded to the wallet automatically.'],
    sections: [
      {
        key: 'services',
        heading: 'Failures by service',
        columns: [
          { key: 'service', label: 'Service', type: 'text' },
          { key: 'attempts', label: 'Attempts', type: 'int' },
          { key: 'failed', label: 'Failed', type: 'int' },
          { key: 'reversed', label: 'Reversed', type: 'int' },
          { key: 'rate', label: 'Failure rate', type: 'pct' },
          { key: 'value', label: 'Value', type: 'money' },
        ],
        rows: svcRows,
      },
      {
        key: 'reasons',
        heading: 'Most common reasons',
        columns: [
          { key: 'reason', label: 'Provider message', type: 'text' },
          { key: 'code', label: 'Code', type: 'text' },
          { key: 'count', label: 'Count', type: 'int' },
        ],
        rows: reasons.map((r) => ({ reason: r.reason, code: r.code || '', count: num(r.n) })),
      },
    ],
  };
}

async function funding(db, p, groupBy) {
  const col = 'f.created_at';
  const trend = await inPeriod(db('wallet_fundings as f'), col, p)
    .where('f.status', SUCCESS)
    .groupByRaw(bucket(col, groupBy))
    .select(
      db.raw(`${bucket(col, groupBy)} AS period`),
      db.raw('COUNT(*) AS n'),
      db.raw('SUM(f.amount) AS amount'),
      db.raw('SUM(f.fee) AS fee'),
      db.raw(`SUM(CASE WHEN f.channel = 'virtual_account' THEN f.amount ELSE 0 END) AS transfer`),
    );
  const byKey = Object.fromEntries(trend.map((r) => [r.period, r]));
  const rows = bucketList(p, groupBy).map((k) => ({
    period: k,
    count: num(byKey[k]?.n),
    amount: num(byKey[k]?.amount),
    card: num(byKey[k]?.amount) - num(byKey[k]?.transfer),
    transfer: num(byKey[k]?.transfer),
    fee: num(byKey[k]?.fee),
  }));
  const statuses = await inPeriod(db('wallet_fundings as f'), col, p)
    .groupBy('f.status')
    .select('f.status', db.raw('COUNT(*) AS n'), db.raw('SUM(f.amount) AS amount'));
  return {
    summary: [
      { label: 'Funded', value: sum(rows, 'amount'), type: 'money' },
      { label: 'Payments', value: sum(rows, 'count'), type: 'int' },
      { label: 'By bank transfer', value: sum(rows, 'transfer'), type: 'money' },
      { label: 'Fees collected', value: sum(rows, 'fee'), type: 'money' },
    ],
    chart: {
      kind: 'line',
      x: 'period',
      series: [
        { key: 'card', label: 'Card' },
        { key: 'transfer', label: 'Bank transfer' },
      ],
    },
    sections: [
      {
        key: 'trend',
        heading: `Funding by ${groupBy}`,
        columns: [
          {
            key: 'period',
            label: groupBy === 'week' ? 'Week of' : groupBy === 'month' ? 'Month' : 'Day',
            type: 'text',
          },
          { key: 'count', label: 'Payments', type: 'int' },
          { key: 'card', label: 'Card', type: 'money' },
          { key: 'transfer', label: 'Bank transfer', type: 'money' },
          { key: 'amount', label: 'Total', type: 'money' },
          { key: 'fee', label: 'Fees', type: 'money' },
        ],
        rows,
        totals: {
          period: 'Total',
          count: sum(rows, 'count'),
          card: sum(rows, 'card'),
          transfer: sum(rows, 'transfer'),
          amount: sum(rows, 'amount'),
          fee: sum(rows, 'fee'),
        },
      },
      {
        key: 'status',
        heading: 'All attempts by status',
        columns: [
          { key: 'status', label: 'Status', type: 'text' },
          { key: 'count', label: 'Count', type: 'int' },
          { key: 'amount', label: 'Amount', type: 'money' },
        ],
        rows: statuses.map((s) => ({ status: s.status, count: num(s.n), amount: num(s.amount) })),
      },
    ],
  };
}

async function referrals(db, p, groupBy) {
  const col = 'r.created_at';
  const trend = await inPeriod(db('referral_rewards as r'), col, p)
    .groupByRaw(bucket(col, groupBy))
    .select(
      db.raw(`${bucket(col, groupBy)} AS period`),
      db.raw(`SUM(r.status = 'credited') AS credited`),
      db.raw(`SUM(r.status = 'skipped') AS skipped`),
      db.raw(
        `SUM(CASE WHEN r.status = 'credited' THEN r.referrer_amount + r.referee_amount ELSE 0 END) AS paid`,
      ),
    );
  const [signups] = await inPeriod(db('users'), 'created_at', p)
    .whereNotNull('referred_by')
    .count({ n: '*' });
  const byKey = Object.fromEntries(trend.map((r) => [r.period, r]));
  const rows = bucketList(p, groupBy).map((k) => ({
    period: k,
    credited: num(byKey[k]?.credited),
    skipped: num(byKey[k]?.skipped),
    paid: num(byKey[k]?.paid),
  }));
  const top = await inPeriod(db('referral_rewards as r'), col, p)
    .where('r.status', 'credited')
    .join('users as u', 'u.id', 'r.referrer_id')
    .groupBy('u.id', 'u.public_id', 'u.first_name', 'u.last_name')
    .select(
      'u.public_id',
      'u.first_name',
      'u.last_name',
      db.raw('COUNT(*) AS n'),
      db.raw('SUM(r.referrer_amount) AS earned'),
    )
    .orderBy('n', 'desc')
    .limit(20);
  return {
    summary: [
      { label: 'Signed up with a code', value: num(signups.n), type: 'int' },
      { label: 'Bonuses paid', value: sum(rows, 'credited'), type: 'int' },
      { label: 'Paid out', value: sum(rows, 'paid'), type: 'money' },
    ],
    sections: [
      {
        key: 'trend',
        heading: `Rewards by ${groupBy}`,
        columns: [
          {
            key: 'period',
            label: groupBy === 'week' ? 'Week of' : groupBy === 'month' ? 'Month' : 'Day',
            type: 'text',
          },
          { key: 'credited', label: 'Paid', type: 'int' },
          { key: 'skipped', label: 'Skipped', type: 'int' },
          { key: 'paid', label: 'Amount', type: 'money' },
        ],
        rows,
        totals: {
          period: 'Total',
          credited: sum(rows, 'credited'),
          skipped: sum(rows, 'skipped'),
          paid: sum(rows, 'paid'),
        },
      },
      {
        key: 'referrers',
        heading: 'Top referrers',
        columns: [
          { key: 'name', label: 'Customer', type: 'text', link: 'user' },
          { key: 'count', label: 'Friends rewarded', type: 'int' },
          { key: 'earned', label: 'Earned', type: 'money' },
        ],
        rows: top.map((u) => ({
          id: u.public_id,
          name: `${u.first_name} ${u.last_name}`,
          count: num(u.n),
          earned: num(u.earned),
        })),
      },
    ],
  };
}

const BUILDERS = { sales, profit, 'top-users': topUsers, failures, funding, referrals };

export async function buildReport(db, kind, { from, to, groupBy = 'day' } = {}) {
  if (!BUILDERS[kind]) throw new HttpError(404, 'NOT_FOUND', 'Unknown report.');
  const p = resolvePeriod({ from, to });
  // Daily rows over a long period are unreadable; switch up automatically.
  const g = groupBy === 'day' && p.days > 62 ? 'week' : groupBy;
  const body = await BUILDERS[kind](db, p, g);
  return {
    kind,
    title: REPORTS[kind],
    period: { from: p.from, to: p.to, days: p.days },
    groupBy: g,
    notes: [],
    ...body,
  };
}

// ── Export helpers ──

const lagosTime = (v) =>
  v ? new Date(new Date(v).getTime() + 3_600_000).toISOString().slice(0, 16).replace('T', ' ') : '';

/** Cell value for spreadsheets: money in naira (number), percents as numbers. */
export function rawCell(col, v) {
  if (v == null) return '';
  if (col.type === 'money') return Math.round(v) / 100;
  if (col.type === 'datetime') return lagosTime(v);
  return v;
}

/** Cell text for PDFs. */
export function textCell(col, v) {
  if (v == null || v === '') return '';
  if (col.type === 'money') return formatNaira(v);
  if (col.type === 'int') return Number(v).toLocaleString('en-NG');
  if (col.type === 'pct') return `${v}%`;
  if (col.type === 'datetime') return lagosTime(v);
  return String(v);
}

/** One flat table for CSV/XLSX: a heading row before each section. */
export function flatten(report) {
  const rows = [];
  for (const s of report.sections) {
    if (rows.length) rows.push([]);
    rows.push([s.heading]);
    rows.push(s.columns.map((c) => (c.type === 'money' ? `${c.label} (NGN)` : c.label)));
    for (const r of s.rows) rows.push(s.columns.map((c) => rawCell(c, r[c.key])));
    if (s.totals) rows.push(s.columns.map((c) => rawCell(c, s.totals[c.key])));
  }
  return rows;
}

export function pdfDoc(report, generatedBy) {
  return {
    title: `The Nine Energy - ${report.title} report`,
    subtitle: `${report.period.from} to ${report.period.to} (Lagos time)${
      report.summary?.length
        ? `   |   ${report.summary.map((s) => `${s.label}: ${textCell(s, s.value)}`).join('   ')}`
        : ''
    }`,
    footer: `Generated ${lagosTime(new Date())} by ${generatedBy}. Confidential.`,
    sections: report.sections.map((s) => ({
      heading: s.heading,
      columns: s.columns.map((c) => ({
        label: c.label,
        align: c.type === 'text' || c.type === 'datetime' ? 'left' : 'right',
      })),
      rows: s.rows.map((r) => s.columns.map((c) => textCell(c, r[c.key]))),
      totals: s.totals ? s.columns.map((c) => textCell(c, s.totals[c.key])) : undefined,
    })),
  };
}
