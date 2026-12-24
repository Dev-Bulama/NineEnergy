import crypto from 'node:crypto';
import http2 from 'node:http2';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { parseJson } from '../lib/json.js';
import { getIntegrationCached } from '../integrations/store.js';
import { capture } from './outbox.js';
import { record } from './index.js';

/**
 * Push notifications to the mobile apps.
 * - Android: Firebase Cloud Messaging (HTTP v1), with the service account saved in
 *   Admin › Integrations › Firebase. Firebase only carries the message; nothing is stored there.
 * - iOS: straight to Apple (APNs, token auth), with the .p8 key in Admin › Integrations.
 * Only devices with a signed-in session receive pushes. Tokens Apple or Google report as
 * gone are cleared. Development and tests capture pushes in the outbox instead.
 */

const driver = () => env.PUSH_DRIVER || (env.isProd ? 'live' : 'capture');

/** Devices of this user that can receive a push now: a token and a live session. */
export async function pushDevices(db, userId) {
  return db('user_devices as d')
    .where('d.user_id', userId)
    .whereNotNull('d.push_token')
    .whereIn('d.platform', ['ios', 'android'])
    .whereExists(
      db('refresh_tokens as r')
        .whereRaw('r.user_id = d.user_id')
        .whereRaw('r.device_id = d.device_id')
        .whereNull('r.revoked_at')
        .where('r.expires_at', '>', db.fn.now())
        .select(db.raw('1')),
    )
    .select('d.id', 'd.platform', 'd.push_token');
}

/**
 * Send one notification to every signed-in phone of the user. Never throws: a push failing
 * must not fail what triggered it.
 * @param {{ title: string, body: string, link?: string|null, category?: string, id?: number }} n
 */
export async function sendPush(
  db,
  userId,
  n,
  { fetchImpl = fetch, broadcastId, mode = driver() } = {},
) {
  let devices;
  try {
    devices = await pushDevices(db, userId);
  } catch (err) {
    logger.warn({ err: err.message }, 'push: device lookup failed');
    return { sent: 0 };
  }
  let sent = 0;
  for (const d of devices) {
    const label = `${d.platform}:${d.push_token.slice(-6)}`;
    if (mode === 'capture') {
      capture({
        channel: 'push',
        to: String(userId),
        template: n.category || 'notice',
        text: `${n.title}\n${n.body}`,
        link: n.link || null,
        platform: d.platform,
      });
      record('push', label, n.category || 'notice', 'captured', { broadcastId });
      sent++;
      continue;
    }
    if (mode === 'log') {
      logger.info({ userId, platform: d.platform }, 'push (log driver, not sent)');
      record('push', label, n.category || 'notice', 'logged', { broadcastId });
      continue;
    }
    try {
      const r =
        d.platform === 'android'
          ? await sendFcm(db, d.push_token, n, fetchImpl)
          : await sendApns(db, d.push_token, n);
      if (r.gone) {
        await db('user_devices')
          .where({ id: d.id })
          .update({ push_token: null, push_token_at: null });
        record('push', label, n.category || 'notice', 'failed', {
          broadcastId,
          error: 'token no longer valid',
        });
      } else if (r.skipped) {
        record('push', label, n.category || 'notice', 'failed', { broadcastId, error: r.skipped });
      } else {
        record('push', label, n.category || 'notice', 'sent', { broadcastId });
        sent++;
      }
    } catch (err) {
      record('push', label, n.category || 'notice', 'failed', { broadcastId, error: err.message });
      logger.warn({ platform: d.platform, err: err.message }, 'push send failed');
    }
  }
  return { sent };
}

// ── Firebase Cloud Messaging (Android) ───────────────────────────────────────────

/** Read and check a Firebase service-account JSON file. Throws a readable message. */
export function parseServiceAccount(text) {
  const sa = parseJson(text, null);
  if (!sa || typeof sa !== 'object') throw new Error('Paste the whole service-account JSON file.');
  for (const k of ['project_id', 'client_email', 'private_key'])
    if (!sa[k]) throw new Error(`The file has no "${k}". Download it again from Firebase.`);
  crypto.createPrivateKey(sa.private_key);
  return sa;
}

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
let fcmToken = null; // { value, exp, email }

/** OAuth access token for FCM from the service account (cached for 50 minutes). */
export async function fcmAccessToken(sa, fetchImpl = fetch) {
  if (fcmToken && fcmToken.email === sa.client_email && fcmToken.exp > Date.now())
    return fcmToken.value;
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  })}`;
  const sig = crypto
    .sign('RSA-SHA256', Buffer.from(unsigned), sa.private_key)
    .toString('base64url');
  const res = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${sig}`,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Google sign-in for Firebase failed (${res.status}).`);
  const j = await res.json();
  fcmToken = { value: j.access_token, exp: Date.now() + 50 * 60_000, email: sa.client_email };
  return j.access_token;
}
export const resetFcmTokenCache = () => {
  fcmToken = null;
};

async function sendFcm(db, token, n, fetchImpl) {
  const cfg = await getIntegrationCached(db, 'fcm');
  if (!cfg.enabled || !cfg.secrets.serviceAccount) return { skipped: 'Firebase is not set up' };
  const sa = parseServiceAccount(cfg.secrets.serviceAccount);
  const access = await fcmAccessToken(sa, fetchImpl);
  const res = await fetchImpl(
    `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: {
          token,
          notification: { title: n.title, body: n.body },
          data: { link: n.link || '', category: n.category || '', id: n.id ? String(n.id) : '' },
          android: {
            priority: 'high',
            notification: { channel_id: channelFor(n.category), sound: 'default' },
          },
        },
      }),
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (res.ok) return { ok: true };
  const body = await res.json().catch(() => ({}));
  const code = body?.error?.details?.find?.((x) => x.errorCode)?.errorCode || body?.error?.status;
  if (
    res.status === 404 ||
    code === 'UNREGISTERED' ||
    (res.status === 400 && code === 'INVALID_ARGUMENT')
  )
    return { gone: true };
  if (res.status === 401) resetFcmTokenCache();
  throw new Error(`Firebase returned ${res.status}${code ? ` ${code}` : ''}`);
}

/** Android notification channels (created by the app): people can mute one kind in Settings. */
export function channelFor(category) {
  if (category === 'promotions') return 'offers';
  if (category === 'security') return 'security';
  return 'account';
}

// ── Apple Push Notification service (iOS) ────────────────────────────────────────

let apnsJwt = null; // { value, exp, keyId }
function apnsToken({ keyId, teamId }, privateKey) {
  if (apnsJwt && apnsJwt.keyId === keyId && apnsJwt.exp > Date.now()) return apnsJwt.value;
  const unsigned = `${b64({ alg: 'ES256', kid: keyId })}.${b64({ iss: teamId, iat: Math.floor(Date.now() / 1000) })}`;
  const sig = crypto
    .sign('sha256', Buffer.from(unsigned), { key: privateKey, dsaEncoding: 'ieee-p1363' })
    .toString('base64url');
  // Apple accepts a provider token for up to an hour and rejects refreshing it too often.
  apnsJwt = { value: `${unsigned}.${sig}`, exp: Date.now() + 40 * 60_000, keyId };
  return apnsJwt.value;
}

async function sendApns(db, token, n) {
  const cfg = await getIntegrationCached(db, 'apns');
  const { keyId, teamId, bundleId } = cfg.public;
  if (!cfg.enabled || !cfg.secrets.privateKey || !keyId || !teamId || !bundleId)
    return { skipped: 'Apple push is not set up' };
  const host =
    cfg.mode === 'live' ? 'https://api.push.apple.com' : 'https://api.sandbox.push.apple.com';
  const payload = JSON.stringify({
    aps: {
      alert: { title: n.title, body: n.body },
      sound: 'default',
      'thread-id': n.category || 'account',
    },
    link: n.link || '',
    category: n.category || '',
  });
  const jwt = apnsToken(cfg.public, cfg.secrets.privateKey);
  return new Promise((resolve, reject) => {
    const client = http2.connect(host);
    client.on('error', reject);
    const req = client.request({
      ':method': 'POST',
      ':path': `/3/device/${token}`,
      authorization: `bearer ${jwt}`,
      'apns-topic': bundleId,
      'apns-push-type': 'alert',
      'apns-priority': '10',
      'content-type': 'application/json',
    });
    req.setTimeout(15_000, () => req.close(http2.constants.NGHTTP2_CANCEL));
    let status = 0;
    let data = '';
    req.on('response', (h) => (status = h[':status']));
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      client.close();
      if (status === 200) return resolve({ ok: true });
      const reason = parseJson(data, {})?.reason;
      if (status === 410 || reason === 'BadDeviceToken' || reason === 'Unregistered')
        return resolve({ gone: true });
      reject(new Error(`Apple returned ${status}${reason ? ` ${reason}` : ''}`));
    });
    req.on('error', (e) => {
      client.close();
      reject(e);
    });
    req.end(payload);
  });
}
