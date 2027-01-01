import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { issueCode } from './codes.js';
import { sendEmail, mailReady } from '../messaging/index.js';

/**
 * Emails a customer asked for that could not be sent (usually: SMTP not set up yet). They wait
 * here, with no code stored, and as soon as email works each customer gets a fresh code that
 * lasts longer than usual. Runs when staff save or test SMTP and every few minutes.
 */
const LATE_TTL_MIN = { verify_email: 24 * 60, claim_account: 24 * 60, password_reset: 120 };
const EXPIRES = { verify_email: '24 hours', claim_account: '24 hours', password_reset: '2 hours' };
const MAX_AGE_DAYS = 30;
const MAX_ATTEMPTS = 5;

export async function queueEmailResend(db, userId, purpose) {
  await db('email_resends')
    .insert({ user_id: userId, purpose })
    .onConflict(['user_id', 'purpose'])
    .ignore();
}

/** Remember a failed send so it goes out once email works. */
export function deliverOrQueue(db, userId, purpose, promise) {
  promise.catch((err) => {
    logger.warn({ what: purpose, err: err.message }, 'email failed; queued to resend');
    return queueEmailResend(db, userId, purpose).catch((e) =>
      logger.warn({ err: e.message }, 'email resend queue write failed'),
    );
  });
}

export const waitingEmails = async (db) =>
  Number((await db('email_resends').count({ n: '*' }).first()).n);

/** Is the email still wanted? (Not verified yet, not claimed yet, account still active.) */
function stillWanted(user, purpose) {
  if (!user || user.status !== 'active' || !user.email) return false;
  if (purpose === 'verify_email') return !user.email_verified_at;
  if (purpose === 'claim_account') return Boolean(user.claim_required);
  return true;
}

let running = null;
export function resendWaitingEmails(db, opts) {
  // One run at a time (a save and the scheduler can both ask).
  running ??= run(db, opts).finally(() => {
    running = null;
  });
  return running;
}

async function run(db, { limit = 300 } = {}) {
  const rows = await db('email_resends').orderBy('id').limit(limit);
  if (!rows.length) return { waiting: 0, sent: 0 };
  if (!(await mailReady())) return { waiting: rows.length, sent: 0, mail: 'not ready' };
  let sent = 0;
  let dropped = 0;
  let failed = 0;
  for (const row of rows) {
    const user = await db('users').where({ id: row.user_id }).first();
    const old = Date.now() - new Date(row.created_at).getTime() > MAX_AGE_DAYS * 86_400_000;
    if (old || !stillWanted(user, row.purpose)) {
      await db('email_resends').where({ id: row.id }).del();
      dropped += 1;
      continue;
    }
    try {
      await sendLate(db, user, row.purpose);
      await db('email_resends').where({ id: row.id }).del();
      sent += 1;
    } catch (err) {
      failed += 1;
      logger.warn({ purpose: row.purpose, err: err.message }, 'late email failed');
      if (row.attempts + 1 >= MAX_ATTEMPTS) await db('email_resends').where({ id: row.id }).del();
      else await db('email_resends').where({ id: row.id }).increment('attempts', 1);
    }
  }
  return { waiting: await waitingEmails(db), sent, dropped, failed };
}

async function sendLate(db, user, purpose) {
  const { code } = await issueCode(db, {
    userId: user.id,
    channel: 'email',
    destination: user.email,
    purpose,
    ttlMinutes: LATE_TTL_MIN[purpose],
    long: purpose === 'password_reset',
    force: true,
  });
  const common = { name: user.first_name, late: true, expires: EXPIRES[purpose] };
  if (purpose === 'password_reset') {
    const url = `${env.APP_URL}/reset-password?token=${encodeURIComponent(code)}`;
    return sendEmail(user.email, 'password_reset', { ...common, url });
  }
  if (purpose === 'claim_account') {
    const link = `${env.APP_URL}/welcome-back?email=${encodeURIComponent(user.email)}&code=sent`;
    return sendEmail(user.email, 'claim_account', { ...common, code, link });
  }
  return sendEmail(user.email, 'verify_email', { ...common, code });
}
