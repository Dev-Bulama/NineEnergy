import { HttpError } from '../lib/errors.js';
import { parseJson } from '../lib/json.js';
import { logger } from '../lib/logger.js';
import { audit } from '../auth/audit.js';
import { notify } from '../notifications/index.js';
import { TEMPLATES } from '../messaging/templates.js';
import { env } from '../config/env.js';

/**
 * Admin › Notifications: broadcasts to customer segments (now or scheduled) and the
 * email/SMS delivery log. In-app delivery is always on; email and SMS are opt-in per
 * broadcast. "Offer" broadcasts follow each customer's Offers-and-news preferences;
 * "service" notices (outages, policy changes) reach everyone in the segment.
 */

const BATCH = 200;
const PARALLEL = 10;
const DAY = 86_400_000;

/** Customers (no staff role) in a segment, as a query on `users as u`. */
export function segmentQuery(db, segment = {}) {
  const q = db('users as u')
    .where('u.status', 'active')
    .whereNotIn(
      'u.id',
      db('user_roles as ur')
        .join('roles as r', 'r.id', 'ur.role_id')
        .where('r.is_staff', true)
        .select('ur.user_id'),
    );
  const since = (days) => new Date(Date.now() - days * DAY);
  const bought = (days) =>
    db('transactions')
      .where('status', 'successful')
      .where('created_at', '>=', since(days))
      .select('user_id');
  if (segment.audience === 'active_30d') q.whereIn('u.id', bought(30));
  if (segment.audience === 'inactive_30d') q.whereNotIn('u.id', bought(30));
  if (segment.audience === 'new_7d') q.where('u.created_at', '>=', since(7));
  if (segment.tier) q.where('u.tier', segment.tier);
  if (segment.minBalance != null)
    q.whereIn('u.id', db('wallets').where('balance', '>=', segment.minBalance).select('user_id'));
  return q;
}

export async function countSegment(db, segment) {
  const [{ n }] = await segmentQuery(db, segment).count({ n: '*' });
  return Number(n);
}

const serialize = (b, stats) => ({
  id: b.id,
  title: b.title,
  body: b.body,
  link: b.link,
  kind: b.kind,
  segment: parseJson(b.segment, {}),
  channels: parseJson(b.channels, {}),
  status: b.status,
  scheduledAt: b.scheduled_at,
  startedAt: b.started_at,
  sentAt: b.sent_at,
  recipients: Number(b.recipients),
  createdBy: b.created_by_name || null,
  createdAt: b.created_at,
  ...(stats ? { delivery: stats } : {}),
});

async function deliveryStats(db, ids) {
  if (!ids.length) return {};
  const rows = await db('message_log')
    .whereIn('broadcast_id', ids)
    .groupBy('broadcast_id', 'channel', 'status')
    .select('broadcast_id', 'channel', 'status')
    .count({ n: '*' });
  const out = {};
  for (const r of rows) {
    const s = (out[r.broadcast_id] ||= { email: {}, sms: {} });
    s[r.channel][r.status] = Number(r.n);
  }
  return out;
}

const withCreator = (db) =>
  db('broadcasts as b')
    .leftJoin('users as u', 'u.id', 'b.created_by')
    .select('b.*', db.raw("CONCAT(u.first_name, ' ', u.last_name) as created_by_name"));

export async function listBroadcasts(db, { status, page = 1, pageSize = 25 } = {}) {
  const base = db('broadcasts');
  if (status) base.where({ status });
  const [{ n }] = await base.clone().count({ n: '*' });
  const q = withCreator(db)
    .orderBy('b.id', 'desc')
    .offset((page - 1) * pageSize)
    .limit(pageSize);
  if (status) q.where('b.status', status);
  const rows = await q;
  const stats = await deliveryStats(
    db,
    rows.map((r) => r.id),
  );
  return {
    total: Number(n),
    page,
    pageSize,
    items: rows.map((r) => serialize(r, stats[r.id] || { email: {}, sms: {} })),
  };
}

export async function getBroadcast(db, id) {
  const b = await withCreator(db).where('b.id', id).first();
  if (!b) throw new HttpError(404, 'NOT_FOUND', 'Broadcast not found.');
  const stats = await deliveryStats(db, [b.id]);
  return serialize(b, stats[b.id] || { email: {}, sms: {} });
}

function checkSchedule(scheduledAt) {
  if (scheduledAt && new Date(scheduledAt) <= new Date(Date.now() + 60_000))
    throw new HttpError(422, 'VALIDATION_ERROR', 'Schedule it at least a minute from now.', {
      fields: { scheduledAt: 'Must be in the future' },
    });
}

const row = (input) => {
  const out = {};
  for (const k of ['title', 'body', 'link', 'kind']) if (input[k] !== undefined) out[k] = input[k];
  if (input.segment !== undefined) out.segment = JSON.stringify(input.segment);
  if (input.channels !== undefined) out.channels = JSON.stringify(input.channels);
  if (input.scheduledAt !== undefined) {
    out.scheduled_at = input.scheduledAt ? new Date(input.scheduledAt) : null;
    out.status = input.scheduledAt ? 'scheduled' : 'draft';
  }
  return out;
};

export async function createBroadcast(db, req, input) {
  checkSchedule(input.scheduledAt);
  const [id] = await db('broadcasts').insert({
    ...row(input),
    recipients: await countSegment(db, input.segment),
    created_by: req.user.id,
  });
  const after = await getBroadcast(db, id);
  await audit(db, req, {
    action: after.status === 'scheduled' ? 'broadcast.schedule' : 'broadcast.create',
    entityType: 'broadcast',
    entityId: id,
    after,
  });
  return after;
}

async function editable(db, id) {
  const b = await getBroadcast(db, id);
  if (!['draft', 'scheduled'].includes(b.status))
    throw new HttpError(409, 'BROADCAST_LOCKED', `This broadcast is ${b.status} and can’t change.`);
  return b;
}

export async function updateBroadcast(db, req, id, input) {
  const before = await editable(db, id);
  checkSchedule(input.scheduledAt);
  const changes = row(input);
  if (input.segment) changes.recipients = await countSegment(db, input.segment);
  await db('broadcasts').where({ id }).update(changes);
  const after = await getBroadcast(db, id);
  await audit(db, req, {
    action: 'broadcast.update',
    entityType: 'broadcast',
    entityId: id,
    before,
    after,
  });
  return after;
}

export async function cancelBroadcast(db, req, id) {
  const before = await editable(db, id);
  await db('broadcasts').where({ id }).update({ status: 'cancelled' });
  const after = await getBroadcast(db, id);
  await audit(db, req, {
    action: 'broadcast.cancel',
    entityType: 'broadcast',
    entityId: id,
    before,
    after,
  });
  return after;
}

/** Atomically move a broadcast to `sending`. Returns false if someone else got it first. */
async function claim(db, id, fromStatuses, { staleBefore } = {}) {
  const q = db('broadcasts').where({ id }).whereIn('status', fromStatuses);
  if (staleBefore) q.where('updated_at', '<', staleBefore);
  const n = await q.update({
    status: 'sending',
    started_at: db.raw('COALESCE(started_at, NOW())'),
  });
  return n === 1;
}

/** Send to every customer in the segment, resuming from the stored cursor. */
export async function deliverBroadcast(db, id) {
  const b = await db('broadcasts').where({ id }).first();
  if (!b || b.status !== 'sending') return { sent: 0 };
  const segment = parseJson(b.segment, {});
  const channels = parseJson(b.channels, {});
  const offer = b.kind === 'offer';
  let cursor = Number(b.cursor_user_id);
  let sent = 0;
  // Before sending, `recipients` is the segment estimate; while sending it counts deliveries.
  if (cursor === 0) await db('broadcasts').where({ id }).update({ recipients: 0 });
  for (;;) {
    const users = await segmentQuery(db, segment)
      .where('u.id', '>', cursor)
      .orderBy('u.id')
      .limit(BATCH)
      .select('u.id', 'u.phone');
    if (!users.length) break;
    for (let i = 0; i < users.length; i += PARALLEL) {
      await Promise.all(
        users.slice(i, i + PARALLEL).map((u) =>
          notify(
            db,
            u.id,
            {
              category: offer ? 'promotions' : 'system',
              type: 'broadcast',
              title: b.title,
              body: b.body,
              link: b.link,
            },
            {
              email: channels.email ? true : undefined,
              // Imported customers who haven't signed in yet may have no phone number.
              sms:
                channels.sms && u.phone
                  ? { to: u.phone, template: 'notice', vars: { title: b.title, body: b.body } }
                  : undefined,
              meta: { broadcastId: b.id },
            },
          ).catch((err) =>
            logger.warn({ broadcast: b.id, err: err.message }, 'broadcast send failed'),
          ),
        ),
      );
    }
    sent += users.length;
    cursor = Number(users[users.length - 1].id);
    await db('broadcasts')
      .where({ id })
      .update({ cursor_user_id: cursor, recipients: db.raw('recipients + ?', [users.length]) });
  }
  await db('broadcasts').where({ id }).update({ status: 'sent', sent_at: new Date() });
  return { sent };
}

export async function sendNow(db, req, id) {
  const before = await editable(db, id);
  if (!(await claim(db, id, ['draft', 'scheduled'])))
    throw new HttpError(409, 'BROADCAST_LOCKED', 'This broadcast is already sending.');
  await audit(db, req, { action: 'broadcast.send', entityType: 'broadcast', entityId: id, before });
  // Deliver in the background; the scheduler job resumes it if this process stops.
  deliverBroadcast(db, id).catch((err) =>
    logger.error({ broadcast: id, err: err.message }, 'broadcast delivery failed'),
  );
  return getBroadcast(db, id);
}

/** Job: start due scheduled broadcasts and resume ones a stopped process left half-sent. */
export async function runDueBroadcasts(db) {
  const now = new Date();
  const due = await db('broadcasts')
    .where((w) =>
      w
        .where((x) => x.where('status', 'scheduled').where('scheduled_at', '<=', now))
        .orWhere((x) =>
          x.where('status', 'sending').where('updated_at', '<', new Date(now - 10 * 60_000)),
        ),
    )
    .select('id', 'status');
  let started = 0;
  for (const b of due) {
    const ok =
      b.status === 'scheduled'
        ? await claim(db, b.id, ['scheduled'])
        : await claim(db, b.id, ['sending'], { staleBefore: new Date(now - 10 * 60_000) });
    if (!ok) continue;
    if (b.status === 'scheduled')
      await audit(db, null, {
        actorId: null,
        action: 'broadcast.send',
        entityType: 'broadcast',
        entityId: b.id,
        after: { trigger: 'schedule' },
      });
    await deliverBroadcast(db, b.id);
    started += 1;
  }
  return { started };
}

// ── Templates and the delivery log ──

const SAMPLE = {
  name: 'Ada',
  code: '482913',
  url: `${env.APP_URL}/reset-password?token=sample`,
  amount: '₦5,000.00',
  balance: '₦12,450.00',
  reference: 'NE-20261221-SAMPLE',
  product: 'Ikeja Electric prepaid',
  beneficiary: '04512345678',
  token: '1234-5678-9012-3456-7890',
  units: '42.1 kWh',
  reason: 'The provider couldn’t complete the order.',
  device: 'Chrome on Windows',
  ip: '102.89.0.1',
  title: 'Scheduled maintenance tonight',
  body: 'Purchases may be slow between 1am and 2am.',
  link: '/app',
  inviter: 'Bola Adeyemi',
  role: 'Finance',
};
const USES = {
  verify_email: 'Email verification code',
  claim_account: 'Welcome back code (customers from the old app)',
  job_application: 'Job application received (to the applicant)',
  job_application_staff: 'New job application (to the opening’s email)',
  verify_phone: 'Phone verification code (SMS)',
  mfa_setup: 'Two-step setup code (SMS)',
  pin_reset: 'Transaction PIN reset code',
  password_reset: 'Password reset link',
  staff_invite: 'Admin invitation (set your password)',
  password_changed: 'Password changed alert',
  wallet_funded: 'Wallet funded receipt',
  purchase_success: 'Purchase receipt (with token or PIN)',
  purchase_refunded: 'Refund notice',
  new_device: 'New sign-in alert',
  notice: 'Notifications and broadcasts',
};

export function listTemplates() {
  return Object.entries(TEMPLATES).map(([key, fn]) => {
    const m = fn({ appUrl: env.APP_URL, ...SAMPLE });
    return {
      key,
      use: USES[key] || key,
      subject: m.subject || null,
      text: m.text,
      html: m.html || null,
    };
  });
}

export async function messageLog(
  db,
  { channel, status, template, broadcastId, page = 1, pageSize = 50 },
) {
  const q = db('message_log as m').leftJoin('broadcasts as b', 'b.id', 'm.broadcast_id');
  if (channel) q.where('m.channel', channel);
  if (status) q.where('m.status', status);
  if (template) q.where('m.template', template);
  if (broadcastId) q.where('m.broadcast_id', broadcastId);
  const [{ n }] = await q.clone().count({ n: '*' });
  const since = new Date(Date.now() - DAY);
  const day = await db('message_log')
    .where('created_at', '>=', since)
    .groupBy('channel', 'status')
    .select('channel', 'status')
    .count({ n: '*' });
  const rows = await q
    .orderBy('m.id', 'desc')
    .offset((page - 1) * pageSize)
    .limit(pageSize)
    .select('m.*', 'b.title as broadcast_title');
  return {
    total: Number(n),
    page,
    pageSize,
    last24h: day.map((d) => ({ channel: d.channel, status: d.status, count: Number(d.n) })),
    items: rows.map((m) => ({
      id: Number(m.id),
      channel: m.channel,
      recipient: m.recipient,
      template: m.template,
      status: m.status,
      error: m.error,
      broadcast: m.broadcast_id ? { id: m.broadcast_id, title: m.broadcast_title } : null,
      createdAt: m.created_at,
    })),
  };
}
