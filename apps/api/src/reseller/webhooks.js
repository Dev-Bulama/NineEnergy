import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { z } from 'zod';
import { HttpError } from '../lib/errors.js';
import { encrypt, decrypt } from '../lib/crypto.js';
import { parseJson } from '../lib/json.js';
import { logger } from '../lib/logger.js';
import { env } from '../config/env.js';
import { transactionQuery } from '../orders/serialize.js';
import { notifyLater } from '../notifications/index.js';
import { apiTransaction } from './serialize.js';
import { RESELLER_TIERS } from './keys.js';

/**
 * Outbound webhooks: one endpoint per reseller account. Each delivery is a POST with a JSON
 * body, signed with the endpoint's secret:
 *   X-Nine-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">
 * Non-2xx answers or timeouts are retried with back-off; after the last try the delivery is
 * marked failed. An endpoint that keeps failing is switched off and the owner is told.
 */

export const EVENTS = ['transaction.successful', 'transaction.failed', 'transaction.reversed'];
export const RETRY_MS = [60_000, 300_000, 1_800_000, 7_200_000, 21_600_000, 43_200_000];
const TIMEOUT_MS = 10_000;
const DISABLE_AFTER = 50; // consecutive failed attempts

export const endpointSchema = z
  .object({
    url: z.string().trim().url('Enter a full URL').max(500),
    events: z.array(z.enum(EVENTS)).min(1, 'Choose at least one event').default(EVENTS),
    isActive: z.boolean().default(true),
  })
  .strict();

// ── Address checks (no callbacks into private networks) ────────────────────────────
function isPrivate(ip) {
  const bl = new net.BlockList();
  for (const [a, p] of [
    ['0.0.0.0', 8],
    ['10.0.0.0', 8],
    ['100.64.0.0', 10],
    ['127.0.0.0', 8],
    ['169.254.0.0', 16],
    ['172.16.0.0', 12],
    ['192.168.0.0', 16],
    ['224.0.0.0', 3],
  ])
    bl.addSubnet(a, p, 'ipv4');
  for (const [a, p] of [
    ['::', 127],
    ['fc00::', 7],
    ['fe80::', 10],
    ['ff00::', 8],
  ])
    bl.addSubnet(a, p, 'ipv6');
  const clean = ip.replace(/^::ffff:/, '');
  return net.isIPv4(clean) ? bl.check(clean, 'ipv4') : bl.check(clean, 'ipv6');
}

/** In production only public HTTPS addresses are allowed; tests may call localhost. */
export async function checkUrl(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new HttpError(422, 'VALIDATION_ERROR', 'Enter a full URL', {
      fields: { url: 'Enter a full URL' },
    });
  }
  const bad = (m) => new HttpError(422, 'VALIDATION_ERROR', m, { fields: { url: m } });
  if (u.username || u.password) throw bad('Don’t put a username or password in the URL');
  if (!env.isProd) {
    if (!['http:', 'https:'].includes(u.protocol)) throw bad('Use an https:// address');
    return u;
  }
  if (u.protocol !== 'https:') throw bad('Use an https:// address');
  if (u.port && u.port !== '443') throw bad('Use the standard HTTPS port');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host)
    ? [host]
    : await dns
        .lookup(host, { all: true })
        .then((r) => r.map((a) => a.address))
        .catch(() => []);
  if (!addrs.length) throw bad('We couldn’t find that address');
  if (addrs.some(isPrivate)) throw bad('Use a public internet address');
  return u;
}

// ── Endpoint ───────────────────────────────────────────────────────────────────────
const serializeEndpoint = (e) =>
  e && {
    url: e.url,
    events: parseJson(e.events, []),
    isActive: Boolean(e.is_active),
    disabledAt: e.disabled_at,
    consecutiveFailures: Number(e.consecutive_failures),
    updatedAt: e.updated_at,
  };

export async function getEndpoint(db, userId) {
  return serializeEndpoint(await db('webhook_endpoints').where({ user_id: userId }).first());
}

const newSecret = () => `whsec_${crypto.randomBytes(24).toString('base64url')}`;

/** Create or update the endpoint. A new endpoint (or `rotate`) returns its secret, once. */
export async function saveEndpoint(db, user, input, { rotate = false } = {}) {
  if (!RESELLER_TIERS.includes(user.tier))
    throw new HttpError(403, 'RESELLER_ONLY', 'Webhooks are for agents and resellers.');
  const data = endpointSchema.parse(input);
  await checkUrl(data.url);
  const existing = await db('webhook_endpoints').where({ user_id: user.id }).first();
  let secret = null;
  const fields = {
    url: data.url,
    events: JSON.stringify(data.events),
    is_active: data.isActive,
    updated_at: new Date(),
    ...(data.isActive ? { disabled_at: null, consecutive_failures: 0 } : {}),
  };
  if (!existing || rotate) {
    secret = newSecret();
    fields.secret_enc = encrypt(secret);
  }
  if (existing) await db('webhook_endpoints').where({ id: existing.id }).update(fields);
  else await db('webhook_endpoints').insert({ user_id: user.id, ...fields });
  return { endpoint: await getEndpoint(db, user.id), secret };
}

export async function rotateSecret(db, user) {
  const e = await db('webhook_endpoints').where({ user_id: user.id }).first();
  if (!e) throw new HttpError(404, 'NOT_FOUND', 'Add a webhook URL first.');
  const secret = newSecret();
  await db('webhook_endpoints')
    .where({ id: e.id })
    .update({ secret_enc: encrypt(secret), updated_at: new Date() });
  return { endpoint: await getEndpoint(db, user.id), secret };
}

export async function deleteEndpoint(db, userId) {
  await db('webhook_endpoints').where({ user_id: userId }).del();
}

export async function recentDeliveries(db, userId, { limit = 20 } = {}) {
  const rows = await db('webhook_deliveries as d')
    .join('webhook_endpoints as e', 'e.id', 'd.endpoint_id')
    .where('e.user_id', userId)
    .orderBy('d.id', 'desc')
    .limit(limit)
    .select('d.*');
  return rows.map((d) => ({
    id: d.event_id,
    event: d.event,
    reference: parseJson(d.payload, {})?.data?.reference || null,
    status: d.status,
    attempts: Number(d.attempts),
    lastStatusCode: d.last_status_code,
    lastError: d.last_error,
    nextAttemptAt: d.status === 'pending' ? d.next_attempt_at : null,
    deliveredAt: d.delivered_at,
    createdAt: d.created_at,
  }));
}

// ── Signing and sending ────────────────────────────────────────────────────────────
export function sign(secret, body, t = Math.floor(Date.now() / 1000)) {
  const v1 = crypto.createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  return `t=${t},v1=${v1}`;
}

/** Queue one event and try it straight away (in the background). */
async function enqueue(db, endpoint, event, data, transactionId = null) {
  const eventId = `evt_${crypto.randomBytes(12).toString('hex')}`;
  const payload = { id: eventId, event, createdAt: new Date().toISOString(), data };
  const [id] = await db('webhook_deliveries').insert({
    endpoint_id: endpoint.id,
    event_id: eventId,
    event,
    transaction_id: transactionId,
    payload: JSON.stringify(payload),
    next_attempt_at: new Date(),
  });
  return { id, eventId };
}

/** Called when an order settles. Silently does nothing for accounts without an endpoint. */
export async function queueTransactionEvent(db, transactionId) {
  try {
    const t = await transactionQuery(db).where('t.id', transactionId).first();
    if (!t || !['successful', 'failed', 'reversed'].includes(t.status)) return;
    const e = await db('webhook_endpoints').where({ user_id: t.user_id, is_active: true }).first();
    if (!e) return;
    const event = `transaction.${t.status}`;
    if (!parseJson(e.events, []).includes(event)) return;
    const { id } = await enqueue(db, e, event, apiTransaction(t), t.id);
    // Deliver now without holding up the caller; the job retries anything that fails.
    setImmediate(() => attempt(db, id).catch(() => {}));
  } catch (err) {
    logger.warn({ err: err.message, transactionId }, 'webhook enqueue failed');
  }
}

/** Send a test event and wait for the answer (Settings › Developers › Send test). */
export async function sendTest(db, userId) {
  const e = await db('webhook_endpoints').where({ user_id: userId }).first();
  if (!e) throw new HttpError(404, 'NOT_FOUND', 'Add a webhook URL first.');
  const { id } = await enqueue(db, e, 'ping', { message: 'Test event from The Nine Energy' });
  await attempt(db, id, { final: true });
  const d = await db('webhook_deliveries').where({ id }).first();
  return {
    ok: d.status === 'delivered',
    statusCode: d.last_status_code,
    error: d.last_error,
  };
}

async function post(url, body, signature) {
  if (env.isProd) await checkUrl(url); // re-check: DNS may have changed since it was saved
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'user-agent': 'NineEnergy-Webhooks/1.0',
      'x-nine-signature': signature,
    },
    body,
    redirect: 'manual',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  await res.arrayBuffer().catch(() => {});
  return res.status;
}

/** One delivery attempt. `final` marks a failure as final straight away (test pings). */
export async function attempt(db, deliveryId, { final = false } = {}) {
  // Claim the row so two workers never send the same attempt.
  const claimed = await db('webhook_deliveries')
    .where({ id: deliveryId, status: 'pending' })
    .where('next_attempt_at', '<=', new Date(Date.now() + 1000))
    .update({ next_attempt_at: new Date(Date.now() + TIMEOUT_MS * 3) });
  if (!claimed) return;
  const d = await db('webhook_deliveries').where({ id: deliveryId }).first();
  const e = await db('webhook_endpoints').where({ id: d.endpoint_id }).first();
  if (!e) return;
  const body = typeof d.payload === 'string' ? d.payload : JSON.stringify(d.payload);
  let status = null;
  let error = null;
  try {
    if (!e.is_active && d.event !== 'ping') throw new Error('Endpoint is switched off');
    status = await post(e.url, body, sign(decrypt(e.secret_enc), body));
    if (status < 200 || status >= 300) error = `HTTP ${status}`;
  } catch (err) {
    error = err.name === 'TimeoutError' ? 'Timed out' : String(err.message || err).slice(0, 300);
  }
  const attempts = Number(d.attempts) + 1;
  if (!error) {
    await db('webhook_deliveries').where({ id: d.id }).update({
      status: 'delivered',
      attempts,
      last_status_code: status,
      last_error: null,
      delivered_at: new Date(),
      next_attempt_at: null,
    });
    if (d.event !== 'ping')
      await db('webhook_endpoints').where({ id: e.id }).update({ consecutive_failures: 0 });
    return;
  }
  const giveUp = final || attempts > RETRY_MS.length;
  await db('webhook_deliveries')
    .where({ id: d.id })
    .update({
      status: giveUp ? 'failed' : 'pending',
      attempts,
      last_status_code: status,
      last_error: error,
      next_attempt_at: giveUp ? null : new Date(Date.now() + RETRY_MS[attempts - 1]),
    });
  if (d.event === 'ping') return;
  await db('webhook_endpoints').where({ id: e.id }).increment('consecutive_failures', 1);
  const fresh = await db('webhook_endpoints').where({ id: e.id }).first();
  if (fresh.is_active && fresh.consecutive_failures >= DISABLE_AFTER) {
    await db('webhook_endpoints')
      .where({ id: e.id })
      .update({ is_active: false, disabled_at: new Date() });
    notifyLater(
      db,
      e.user_id,
      {
        category: 'support',
        type: 'webhook.disabled',
        title: 'Your webhook was switched off',
        body: `${DISABLE_AFTER} deliveries in a row failed. Fix the URL, then switch it back on in Settings › Developers.`,
        link: '/app/settings/developers',
      },
      { email: true, always: true },
    );
  }
}

/** Job: retry deliveries that are due. */
export async function deliverDue(db, { limit = 100 } = {}) {
  const due = await db('webhook_deliveries')
    .where({ status: 'pending' })
    .where('next_attempt_at', '<=', new Date())
    .orderBy('next_attempt_at')
    .limit(limit)
    .pluck('id');
  for (const id of due) await attempt(db, id);
  return { attempted: due.length };
}
