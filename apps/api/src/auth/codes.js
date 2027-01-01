import { hmac, randomCode, randomToken, safeEqual } from '../lib/crypto.js';
import { HttpError } from '../lib/errors.js';

const CODE_TTL_MIN = 10;
const MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_S = 60;
const MAX_PER_HOUR = 5;

/**
 * Issue a 6-digit code (or a long token for password reset). Earlier unconsumed codes for the
 * same purpose are invalidated. Enforces a resend cooldown and an hourly cap.
 * @returns {Promise<{code:string, resendIn:number}>}
 */
export async function issueCode(
  db,
  { userId, channel, destination, purpose, ttlMinutes = CODE_TTL_MIN, long = false, force = false },
) {
  const recent = await db('verification_codes')
    .where({ user_id: userId, purpose })
    .where('created_at', '>', new Date(Date.now() - 36e5))
    .orderBy('id', 'desc')
    .select('created_at');
  if (
    !force &&
    recent[0] &&
    Date.now() - new Date(recent[0].created_at).getTime() < RESEND_COOLDOWN_S * 1000
  ) {
    const wait =
      RESEND_COOLDOWN_S -
      Math.floor((Date.now() - new Date(recent[0].created_at).getTime()) / 1000);
    throw new HttpError(
      429,
      'CODE_COOLDOWN',
      `Please wait ${wait}s before requesting another code.`,
      { retryAfter: wait },
    );
  }
  if (!force && recent.length >= MAX_PER_HOUR) {
    throw new HttpError(429, 'CODE_LIMIT', 'Too many codes requested. Try again in an hour.');
  }
  await db('verification_codes')
    .where({ user_id: userId, purpose })
    .whereNull('consumed_at')
    .update({ consumed_at: db.fn.now() });
  const code = long ? randomToken(32) : randomCode();
  await db('verification_codes').insert({
    user_id: userId,
    channel,
    destination,
    purpose,
    code_hash: hmac(code),
    expires_at: new Date(Date.now() + ttlMinutes * 60_000),
  });
  return { code, resendIn: RESEND_COOLDOWN_S };
}

/**
 * Check and consume the latest code for (user, purpose). Wrong codes count toward a 5-attempt
 * limit, after which a new code must be requested.
 */
export async function consumeCode(db, { userId, purpose, code }) {
  return db.transaction(async (trx) => {
    const row = await trx('verification_codes')
      .where({ user_id: userId, purpose })
      .whereNull('consumed_at')
      .orderBy('id', 'desc')
      .forUpdate()
      .first();
    if (!row || new Date(row.expires_at).getTime() <= Date.now()) {
      throw new HttpError(400, 'CODE_EXPIRED', 'This code has expired. Request a new one.');
    }
    if (row.attempts >= MAX_ATTEMPTS) {
      throw new HttpError(400, 'CODE_ATTEMPTS', 'Too many wrong attempts. Request a new code.');
    }
    if (!safeEqual(row.code_hash, hmac(code))) {
      await trx('verification_codes').where({ id: row.id }).increment('attempts', 1);
      throw new HttpError(400, 'CODE_INVALID', 'That code is incorrect.');
    }
    await trx('verification_codes').where({ id: row.id }).update({ consumed_at: trx.fn.now() });
    return row;
  });
}

/** Consume a password-reset token (looked up by its keyed hash). Returns the row or null. */
export async function consumeResetToken(db, token) {
  return db.transaction(async (trx) => {
    const row = await trx('verification_codes')
      .where({ code_hash: hmac(token), purpose: 'password_reset' })
      .whereNull('consumed_at')
      .forUpdate()
      .first();
    if (!row || new Date(row.expires_at).getTime() <= Date.now()) return null;
    await trx('verification_codes').where({ id: row.id }).update({ consumed_at: trx.fn.now() });
    return row;
  });
}
