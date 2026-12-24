import { imageUrl } from '../catalogue/service.js';
import { formatNaira } from '@nine/shared';
import { HttpError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { verifyPin } from '../auth/pin.js';
import { getSetting } from '../services/settings.js';
import { notifyLater } from '../notifications/index.js';
import { buildOrder, createPurchase } from './purchase.js';

/**
 * Scheduled and recurring purchases ("₦5,000 electricity every 1st of the month").
 * The PIN is checked when the schedule is created; each run buys through the normal purchase
 * path (same ledger, limits and requery), with an idempotency key per run so a retried job
 * never buys twice. A run is skipped (not failed) when the wallet is short.
 */

const LAGOS_MS = 3_600_000; // Africa/Lagos is UTC+1 all year

/** Next run strictly after `after`, in UTC. `startDate` (YYYY-MM-DD) is for one-off runs. */
export function nextRunAt(s, after = new Date()) {
  const [hh, mm] = String(s.time_of_day || '09:00')
    .split(':')
    .map(Number);
  // Work in "Lagos wall clock as UTC" and convert back at the end.
  const local = new Date(after.getTime() + LAGOS_MS);
  const at = (y, m, d) => new Date(Date.UTC(y, m, d, hh, mm) - LAGOS_MS);
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth();
  const d = local.getUTCDate();
  if (s.frequency === 'once') {
    const [sy, sm, sd] = String(s.start_date || '')
      .split('-')
      .map(Number);
    const t = sy ? at(sy, sm - 1, sd) : at(y, m, d);
    return t > after ? t : null;
  }
  if (s.frequency === 'daily') {
    const t = at(y, m, d);
    return t > after ? t : at(y, m, d + 1);
  }
  if (s.frequency === 'weekly') {
    const dow = Number(s.day_of_week ?? 1);
    let add = (dow - local.getUTCDay() + 7) % 7;
    let t = at(y, m, d + add);
    if (t <= after) t = at(y, m, d + add + 7);
    return t;
  }
  // monthly (days 1–28 so every month has the day)
  const dom = Math.min(28, Math.max(1, Number(s.day_of_month ?? 1)));
  let t = at(y, m, dom);
  if (t <= after) t = at(y, m + 1, dom);
  return t;
}

function orderInput(s, service, extra = {}) {
  return {
    service: service.code,
    variation: s.variation_code || undefined,
    beneficiary: s.beneficiary,
    phone: s.phone || undefined,
    amount: s.amount != null ? Number(s.amount) : undefined,
    subscriptionType: s.subscription_type || undefined,
    ...extra,
  };
}

export async function createSchedule(db, user, input) {
  const cfg = await getSetting(db, 'scheduled.purchases');
  const [{ n }] = await db('scheduled_purchases')
    .where({ user_id: user.id })
    .whereIn('status', ['active', 'paused'])
    .count({ n: '*' });
  if (Number(n) >= (cfg.maxActivePerUser || 20))
    throw new HttpError(422, 'TOO_MANY_SCHEDULES', 'You have the maximum number of schedules.');
  // Validates the service, beneficiary (incl. meter/smartcard check) and price now.
  const order = await buildOrder(db, user, input);
  await verifyPin(db, user.id, input.pin);
  const row = {
    user_id: user.id,
    label: input.label || null,
    service_id: order.service.id,
    variation_code: order.variation?.code || null,
    beneficiary: order.beneficiary,
    phone: order.phone,
    amount: order.variation?.fixed_price ? null : order.quote.amount,
    subscription_type: order.subscriptionType,
    frequency: input.frequency,
    day_of_week: input.frequency === 'weekly' ? input.dayOfWeek : null,
    day_of_month: input.frequency === 'monthly' ? input.dayOfMonth : null,
    time_of_day: input.timeOfDay || '09:00',
    status: 'active',
  };
  const next = nextRunAt({ ...row, start_date: input.startDate });
  if (!next)
    throw new HttpError(422, 'VALIDATION_ERROR', 'Choose a date and time in the future.', {
      fields: { startDate: 'Choose a future date' },
    });
  const [id] = await db('scheduled_purchases').insert({ ...row, next_run_at: next });
  return db('scheduled_purchases').where({ id }).first();
}

export async function updateSchedule(db, user, id, { status, label }) {
  const s = await db('scheduled_purchases').where({ id, user_id: user.id }).first();
  if (!s || s.status === 'cancelled') throw new HttpError(404, 'NOT_FOUND', 'Schedule not found.');
  const patch = {};
  if (label !== undefined) patch.label = label || null;
  if (status === 'paused' && s.status === 'active') patch.status = 'paused';
  if (status === 'active' && s.status === 'paused') {
    patch.status = 'active';
    patch.next_run_at = nextRunAt(s, new Date());
    if (!patch.next_run_at) patch.status = 'completed';
  }
  if (status === 'cancelled') Object.assign(patch, { status: 'cancelled', next_run_at: null });
  if (Object.keys(patch).length) await db('scheduled_purchases').where({ id }).update(patch);
  return db('scheduled_purchases').where({ id }).first();
}

const notice = (db, s, title, body, link = '/app/scheduled') =>
  notifyLater(
    db,
    s.user_id,
    { category: 'reminders', type: 'scheduled_purchase', title, body, link },
    { email: true },
  );

const describe = (s, service) =>
  `${service.short_name || service.name} for ${s.beneficiary}${s.amount != null ? ` (${formatNaira(Number(s.amount))})` : ''}`;

/** Run every due schedule once. Each row is claimed with a conditional update. */
export async function runDueSchedules(db, { now = new Date(), limit = 50 } = {}) {
  const due = await db('scheduled_purchases')
    .where({ status: 'active', locked: false })
    .where('next_run_at', '<=', now)
    .orderBy('next_run_at')
    .limit(limit);
  const summary = { due: due.length, successful: 0, pending: 0, failed: 0, skipped: 0, errors: 0 };
  for (const s of due) {
    const claimed = await db('scheduled_purchases')
      .where({ id: s.id, locked: false, status: 'active' })
      .update({ locked: true });
    if (!claimed) continue;
    const runAt = new Date(s.next_run_at);
    const patch = { locked: false, last_run_at: now, run_count: s.run_count + 1 };
    const next = s.frequency === 'once' ? null : nextRunAt(s, new Date(Math.max(now, runAt)));
    patch.next_run_at = next;
    if (!next) patch.status = 'completed';
    try {
      const user = await db('users').where({ id: s.user_id }).first();
      const service = await db('services').where({ id: s.service_id }).first();
      if (!user || user.status !== 'active') {
        Object.assign(patch, {
          status: 'cancelled',
          next_run_at: null,
          last_result: 'error',
          last_message: 'Account inactive',
        });
        continue;
      }
      const input = orderInput(s, service);
      const order = await buildOrder(db, user, input);
      const wallet = await db('wallets').where({ user_id: user.id }).first('balance');
      const balance = Number(wallet?.balance || 0);
      if (balance < order.quote.total) {
        summary.skipped++;
        Object.assign(patch, {
          last_result: 'skipped_balance',
          last_message: `Skipped: wallet had ${formatNaira(balance)}, needed ${formatNaira(order.quote.total)}`,
        });
        notice(
          db,
          s,
          'Scheduled purchase skipped',
          `We skipped ${describe(s, service)} because your wallet balance was ${formatNaira(balance)}. Top up to keep your schedule running.`,
          '/app/wallet',
        );
        continue;
      }
      const t = await createPurchase(db, user, input, {
        channel: 'schedule',
        skipPin: true,
        scheduledId: s.id,
        idempotencyKey: `sched-${s.id}-${runAt.getTime()}`,
      });
      patch.last_transaction_id = t.id;
      patch.last_result =
        t.status === 'successful' ? 'successful' : t.status === 'failed' ? 'failed' : 'pending';
      patch.last_message = t.reference;
      summary[patch.last_result === 'pending' ? 'pending' : patch.last_result]++;
      // The purchase itself sends the receipt/refund notification.
    } catch (err) {
      summary.errors++;
      const message = err instanceof HttpError ? err.message : 'Something went wrong';
      if (!(err instanceof HttpError))
        logger.error({ err: err.message, id: s.id }, 'scheduled run failed');
      Object.assign(patch, { last_result: 'error', last_message: message.slice(0, 255) });
      notice(db, s, 'Scheduled purchase didn’t run', message);
    } finally {
      await db('scheduled_purchases').where({ id: s.id }).update(patch);
    }
  }
  return summary;
}

/** Remind users before a run (and warn when the wallet is short). */
export async function sendScheduleReminders(db, { now = new Date() } = {}) {
  const { reminderHoursBefore = 24 } = await getSetting(db, 'scheduled.purchases');
  if (!reminderHoursBefore) return { reminded: 0 };
  const rows = await db('scheduled_purchases as p')
    .join('services as s', 's.id', 'p.service_id')
    .where('p.status', 'active')
    .where('p.next_run_at', '>', now)
    .where('p.next_run_at', '<=', new Date(now.getTime() + reminderHoursBefore * 3_600_000))
    .where((w) => w.whereNull('p.reminded_for').orWhereRaw('p.reminded_for <> p.next_run_at'))
    .select('p.*', 's.short_name', 's.name')
    .limit(200);
  for (const p of rows) {
    const wallet = await db('wallets').where({ user_id: p.user_id }).first('balance');
    const short = p.amount != null && Number(wallet?.balance || 0) < Number(p.amount);
    const when = new Date(p.next_run_at).toLocaleString('en-NG', {
      timeZone: 'Africa/Lagos',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
    });
    notice(
      db,
      p,
      'Upcoming scheduled purchase',
      `${describe(p, p)} runs ${when}.${short ? ' Your wallet balance is too low for it: top up before then.' : ''}`,
    );
    await db('scheduled_purchases').where({ id: p.id }).update({ reminded_for: p.next_run_at });
  }
  return { reminded: rows.length };
}

export function serializeSchedule(s) {
  return {
    id: Number(s.id),
    label: s.label,
    service: s.service_code
      ? {
          code: s.service_code,
          name: s.service_name,
          category: s.category_slug,
          image: imageUrl(s),
        }
      : undefined,
    variation: s.variation_code,
    variationName: s.variation_name || null,
    beneficiary: s.beneficiary,
    amount: s.amount != null ? Number(s.amount) : null,
    frequency: s.frequency,
    dayOfWeek: s.day_of_week,
    dayOfMonth: s.day_of_month,
    timeOfDay: s.time_of_day,
    nextRunAt: s.next_run_at,
    status: s.status,
    lastRunAt: s.last_run_at,
    lastResult: s.last_result,
    lastMessage: s.last_message,
    runCount: s.run_count,
    createdAt: s.created_at,
  };
}
