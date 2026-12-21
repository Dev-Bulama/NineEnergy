import crypto from 'node:crypto';
import { randomToken, sha256 } from '../lib/crypto.js';
import { signAccessToken, ACCESS_TTL_SECONDS } from '../lib/jwt.js';
import { getSetting } from '../services/settings.js';
import { getAccess } from './users.js';

export const REFRESH_TTL_DAYS = 30; // ceiling; the cookie lives this long at most
const ROTATION_GRACE_MS = 30_000; // concurrent refreshes from several tabs

/** Session lengths from the `auth.sessions` setting (admin-editable). */
async function expiry(db, persistent) {
  const s = (await getSetting(db, 'auth.sessions')) || {};
  const days = Math.min(Number(s.rememberDays) || REFRESH_TTL_DAYS, REFRESH_TTL_DAYS);
  const hours = Number(s.shortHours) || 24;
  return new Date(Date.now() + (persistent ? days * 864e5 : hours * 36e5));
}

/**
 * Start a session (token family) for a user and return both tokens.
 * @returns {Promise<{accessToken:string, refreshToken:string, sessionId:string, persistent:boolean, expiresIn:number}>}
 */
export async function createSession(
  db,
  user,
  { platform, deviceId, userAgent, ip, persistent, staff },
) {
  const sessionId = crypto.randomUUID();
  const refreshToken = randomToken(32);
  await db('refresh_tokens').insert({
    user_id: user.id,
    session_id: sessionId,
    token_hash: sha256(refreshToken),
    platform,
    device_id: deviceId,
    user_agent: userAgent?.slice(0, 255) ?? null,
    ip,
    persistent,
    expires_at: await expiry(db, persistent),
  });
  const accessToken = await signAccessToken({
    userId: user.id,
    sessionId,
    tokenVersion: user.token_version,
    staff,
  });
  return { accessToken, refreshToken, sessionId, persistent, expiresIn: ACCESS_TTL_SECONDS };
}

/**
 * Rotate a refresh token. Presenting an already-rotated token outside the grace window means
 * it was stolen (or replayed): the whole session is revoked.
 * @returns {Promise<{ok:true, user, sessionId, refreshToken, persistent} | {ok:false, reason:string}>}
 */
export async function rotateRefreshToken(db, presented, { ip, userAgent }) {
  if (!presented || presented.length > 200) return { ok: false, reason: 'missing' };
  const hash = sha256(presented);
  return db.transaction(async (trx) => {
    const row = await trx('refresh_tokens').where({ token_hash: hash }).forUpdate().first();
    if (!row) return { ok: false, reason: 'unknown' };
    if (row.revoked_at) {
      if (
        row.revoked_reason === 'rotated' &&
        Date.now() - new Date(row.revoked_at).getTime() < ROTATION_GRACE_MS
      ) {
        return { ok: false, reason: 'stale' };
      }
      if (row.revoked_reason === 'rotated') {
        await trx('refresh_tokens')
          .where({ session_id: row.session_id })
          .whereNull('revoked_at')
          .update({ revoked_at: trx.fn.now(), revoked_reason: 'reuse_detected' });
        return {
          ok: false,
          reason: 'reuse_detected',
          userId: row.user_id,
          sessionId: row.session_id,
        };
      }
      return { ok: false, reason: 'revoked' };
    }
    if (new Date(row.expires_at).getTime() <= Date.now()) return { ok: false, reason: 'expired' };
    const user = await trx('users').where({ id: row.user_id }).first();
    if (!user || user.status !== 'active') return { ok: false, reason: 'user_inactive' };
    // Staff are signed out after a quiet spell. Every refresh writes a new row, so the
    // current row's created_at is the last time the session was active.
    const idle = Number((await getSetting(trx, 'auth.sessions'))?.staffIdleMinutes) || 0;
    if (
      idle &&
      Date.now() - new Date(row.created_at).getTime() > idle * 60_000 &&
      (await getAccess(trx, user.id)).isStaff
    ) {
      await trx('refresh_tokens')
        .where({ session_id: row.session_id })
        .whereNull('revoked_at')
        .update({ revoked_at: trx.fn.now(), revoked_reason: 'idle' });
      return { ok: false, reason: 'idle' };
    }

    const refreshToken = randomToken(32);
    const [newId] = await trx('refresh_tokens').insert({
      user_id: row.user_id,
      session_id: row.session_id,
      token_hash: sha256(refreshToken),
      platform: row.platform,
      device_id: row.device_id,
      user_agent: userAgent?.slice(0, 255) ?? row.user_agent,
      ip,
      persistent: row.persistent,
      expires_at: await expiry(trx, Boolean(row.persistent)),
      last_used_at: trx.fn.now(),
    });
    await trx('refresh_tokens')
      .where({ id: row.id })
      .update({ revoked_at: trx.fn.now(), revoked_reason: 'rotated', replaced_by: newId });
    return {
      ok: true,
      user,
      sessionId: row.session_id,
      refreshToken,
      persistent: Boolean(row.persistent),
    };
  });
}

/** Is this session still live? (checked on every authenticated request) */
export async function isSessionActive(db, userId, sessionId) {
  const row = await db('refresh_tokens')
    .where({ user_id: userId, session_id: sessionId })
    .whereNull('revoked_at')
    .where('expires_at', '>', db.fn.now())
    .first('id');
  return Boolean(row);
}

export function revokeSession(db, userId, sessionId, reason = 'logout') {
  return db('refresh_tokens')
    .where({ user_id: userId, session_id: sessionId })
    .whereNull('revoked_at')
    .update({ revoked_at: db.fn.now(), revoked_reason: reason });
}

export function revokeAllSessions(db, userId, { except, reason = 'revoke_all' } = {}) {
  const q = db('refresh_tokens').where({ user_id: userId }).whereNull('revoked_at');
  if (except) q.whereNot({ session_id: except });
  return q.update({ revoked_at: db.fn.now(), revoked_reason: reason });
}

/** Active sessions, one row per family, newest activity first. */
export async function listSessions(db, userId) {
  const rows = await db('refresh_tokens')
    .where({ user_id: userId })
    .whereNull('revoked_at')
    .where('expires_at', '>', db.fn.now())
    .select('session_id', 'platform', 'device_id', 'user_agent', 'ip', 'created_at', 'last_used_at')
    .orderBy('id', 'desc');
  const firsts = await db('refresh_tokens')
    .where({ user_id: userId })
    .whereIn(
      'session_id',
      rows.map((r) => r.session_id),
    )
    .groupBy('session_id')
    .select('session_id', db.raw('MIN(created_at) as started_at'));
  const started = Object.fromEntries(firsts.map((f) => [f.session_id, f.started_at]));
  return rows.map((r) => ({
    id: r.session_id,
    platform: r.platform,
    userAgent: r.user_agent,
    ip: r.ip,
    startedAt: started[r.session_id] ?? r.created_at,
    lastActiveAt: r.last_used_at ?? r.created_at,
  }));
}
