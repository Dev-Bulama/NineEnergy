import { maskEmail, maskPhone, CLAIM_MESSAGE } from '@nine/shared';
import { resolveSignupCode } from '../marketers/index.js';
import { HttpError } from '../lib/errors.js';
import { hashSecret, verifySecret, dummyVerify } from '../lib/passwords.js';
import { sha256, randomToken } from '../lib/crypto.js';
import { signMfaToken, verifyMfaToken } from '../lib/jwt.js';
import { logger } from '../lib/logger.js';
import { env } from '../config/env.js';
import { sendEmail, sendSms } from '../messaging/index.js';
import { deliverOrQueue } from './emailResends.js';
import { notifyLater } from '../notifications/index.js';
import { getSetting, verificationPolicy } from '../services/settings.js';
import { createUser, findByIdentifier, getAccess } from './users.js';
import { createSession, revokeAllSessions } from './sessions.js';
import { issueCode, consumeCode, consumeResetToken } from './codes.js';
import { checkTotp, useRecoveryCode } from './totp.js';
import { captchaEnabled, verifyCaptcha } from './captcha.js';
import { audit } from './audit.js';
import { verifyGoogleCredential } from './google.js';

const INVALID = () =>
  new HttpError(401, 'INVALID_CREDENTIALS', 'Incorrect email/phone or password.');

/** Fire-and-forget delivery: a failed email/SMS must not fail the request, nor log content. */
/** An account brought over from the old app that hasn't been confirmed yet. */
const claimRequired = (user) =>
  new HttpError(409, 'CLAIM_REQUIRED', CLAIM_MESSAGE, {
    email: maskEmail(user.email),
    needsPhone: !user.phone,
  });

function deliver(promise, what) {
  promise.catch((err) => logger.warn({ what, err: err.message }, 'message delivery failed'));
}

function recordLogin(db, { userId = null, identifier = null, success, reason = null, ctx }) {
  return db('login_history').insert({
    user_id: userId,
    identifier: identifier?.slice(0, 190) ?? null,
    success,
    reason,
    ip: ctx.ip,
    user_agent: ctx.userAgent?.slice(0, 255) ?? null,
    platform: ctx.platform,
  });
}

async function recentFailures(db, { identifier, ip }) {
  const since = new Date(Date.now() - 15 * 60_000);
  const [{ n }] = await db('login_history')
    .where('success', false)
    .where('created_at', '>', since)
    .where((q) => q.where('identifier', identifier).orWhere('ip', ip))
    .count({ n: '*' });
  return Number(n);
}

// ── Signup ──────────────────────────────────────────────────────────────────

export async function signup(db, input, ctx) {
  if ((await captchaEnabled(db)) && !(await verifyCaptcha(db, input.captchaToken, ctx.ip))) {
    throw new HttpError(400, 'CAPTCHA_REQUIRED', 'Please complete the security check.');
  }
  const taken =
    (await db('users').where({ email: input.email }).first()) ||
    (await db('users').where({ phone: input.phone }).first());
  if (taken?.claim_required && taken.status === 'active') throw claimRequired(taken);
  if (await db('users').where({ email: input.email }).first('id')) {
    throw new HttpError(
      409,
      'EMAIL_TAKEN',
      'An account with this email already exists. Try signing in.',
      {
        fields: { email: 'An account with this email already exists' },
      },
    );
  }
  if (await db('users').where({ phone: input.phone }).first('id')) {
    throw new HttpError(409, 'PHONE_TAKEN', 'An account with this phone number already exists.', {
      fields: { phone: 'An account with this phone number already exists' },
    });
  }
  const { referredBy, marketerId } = await resolveSignupCode(db, input.referralCode);
  const userId = await createUser(db, {
    ...input,
    referredBy,
    extra: marketerId ? { marketer_id: marketerId } : {},
  });
  const user = await db('users').where({ id: userId }).first();

  // Codes go out only for what this site requires (Admin › Settings › Security).
  const policy = await verificationPolicy(db);
  if (policy.email) await sendVerification(db, user, 'email').catch(() => {});
  if (policy.phone) await sendVerification(db, user, 'phone').catch(() => {});
  await recordLogin(db, { userId, success: true, reason: 'signup', ctx });
  const session = await createSession(db, user, { ...ctx, persistent: true, staff: false });
  await touchDevice(db, user, ctx);
  return { user, session };
}

// ── Email / phone verification ──────────────────────────────────────────────

export async function sendVerification(db, user, kind) {
  if (kind === 'email') {
    if (user.email_verified_at)
      throw new HttpError(409, 'ALREADY_VERIFIED', 'Your email is already verified.');
    const { code, resendIn } = await issueCode(db, {
      userId: user.id,
      channel: 'email',
      destination: user.email,
      purpose: 'verify_email',
    });
    deliverOrQueue(
      db,
      user.id,
      'verify_email',
      sendEmail(user.email, 'verify_email', { code, name: user.first_name }),
    );
    return { destination: maskEmail(user.email), resendIn };
  }
  if (user.phone_verified_at)
    throw new HttpError(409, 'ALREADY_VERIFIED', 'Your phone number is already verified.');
  const { code, resendIn } = await issueCode(db, {
    userId: user.id,
    channel: 'sms',
    destination: user.phone,
    purpose: 'verify_phone',
  });
  deliver(sendSms(user.phone, 'verify_phone', { code }), 'verify_phone');
  return { destination: maskPhone(user.phone), resendIn };
}

export async function confirmVerification(db, user, kind, code) {
  const purpose = kind === 'email' ? 'verify_email' : 'verify_phone';
  const column = kind === 'email' ? 'email_verified_at' : 'phone_verified_at';
  if (user[column]) return;
  await consumeCode(db, { userId: user.id, purpose, code });
  await db('users')
    .where({ id: user.id })
    .update({ [column]: db.fn.now() });
}

// ── Login ───────────────────────────────────────────────────────────────────

/**
 * Password step. Returns either a session, or { mfa } when a second factor is needed.
 * @param ctx {{ ip, userAgent, platform, deviceId, trustToken }}
 */
export async function login(db, input, ctx) {
  const identifier = input.identifier.trim().toLowerCase();
  const threshold = await getSetting(db, 'auth.captchaAfterFailures');
  if (
    (await captchaEnabled(db)) &&
    (await recentFailures(db, { identifier, ip: ctx.ip })) >= threshold
  ) {
    if (!(await verifyCaptcha(db, input.captchaToken, ctx.ip))) {
      throw new HttpError(400, 'CAPTCHA_REQUIRED', 'Please complete the security check.');
    }
  }

  const user = await findByIdentifier(db, identifier);
  if (!user || user.status === 'deleted') {
    await dummyVerify(input.password);
    await recordLogin(db, { identifier, success: false, reason: 'unknown_user', ctx });
    throw INVALID();
  }

  // Nobody knows an imported account's password: send them to "Welcome back" instead.
  if (user.claim_required && user.status === 'active') {
    await dummyVerify(input.password);
    await recordLogin(db, { userId: user.id, identifier, success: false, reason: 'claim', ctx });
    throw claimRequired(user);
  }

  if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
    await recordLogin(db, { userId: user.id, identifier, success: false, reason: 'locked', ctx });
    throw lockedError(user.locked_until);
  }

  if (!(await verifySecret(user.password_hash, input.password))) {
    await registerFailure(db, user);
    await recordLogin(db, {
      userId: user.id,
      identifier,
      success: false,
      reason: 'bad_password',
      ctx,
    });
    const fresh = await db('users').where({ id: user.id }).first('locked_until');
    if (fresh.locked_until) throw lockedError(fresh.locked_until);
    throw INVALID();
  }

  return afterFirstFactor(db, user, input, ctx, identifier);
}

/**
 * After the first factor (password or Google): account status, then two-step sign-in when
 * the device isn't trusted, else a session.
 */
async function afterFirstFactor(db, user, input, ctx, identifier, { skipMfa = false } = {}) {
  if (user.status === 'suspended' || user.status === 'banned') {
    await recordLogin(db, {
      userId: user.id,
      identifier,
      success: false,
      reason: user.status,
      ctx,
    });
    throw new HttpError(
      403,
      user.status === 'banned' ? 'ACCOUNT_BANNED' : 'ACCOUNT_SUSPENDED',
      user.status === 'banned'
        ? 'This account has been closed. Please contact support.'
        : 'This account is suspended. Please contact support.',
    );
  }

  if (user.failed_login_count)
    await db('users').where({ id: user.id }).update({ failed_login_count: 0 });

  if (!skipMfa && user.two_factor_method !== 'none' && !(await isTrustedDevice(db, user, ctx))) {
    const mfa = { method: user.two_factor_method };
    if (user.two_factor_method === 'sms') {
      const { code, resendIn } = await issueCode(db, {
        userId: user.id,
        channel: 'sms',
        destination: user.phone,
        purpose: 'login_2fa',
      }).catch((e) => {
        if (e.code === 'CODE_COOLDOWN') return { code: null, resendIn: e.details?.retryAfter };
        throw e;
      });
      if (code) deliver(sendSms(user.phone, 'login_2fa', { code }), 'login_2fa');
      Object.assign(mfa, { destination: maskPhone(user.phone), resendIn });
    }
    mfa.mfaToken = await signMfaToken({
      userId: user.id,
      remember: input.remember,
      platform: ctx.platform,
      method: user.two_factor_method,
    });
    return { mfa };
  }

  return completeLogin(db, user, { ...ctx, persistent: input.remember });
}

// ── Passkeys ────────────────────────────────────────────────────────────────

/**
 * Sign-in with a verified passkey (fingerprint, face or device PIN). A passkey is two
 * factors in one (the device, and what unlocks it), so customers skip two-step sign-in.
 * Staff still enter their authenticator code as well.
 */
export async function passkeySignIn(db, user, { remember }, ctx) {
  if (!user || user.status === 'deleted') throw INVALID();
  const access = await getAccess(db, user.id);
  return afterFirstFactor(db, user, { remember }, ctx, null, { skipMfa: !access.isStaff });
}

// ── Google ──────────────────────────────────────────────────────────────────

/** Whether "Continue with Google" is on, and the client ID the browser needs. */
export async function googleConfig(db) {
  const cfg = await getSetting(db, 'auth.google');
  return cfg?.enabled && cfg.clientId ? { clientId: cfg.clientId } : null;
}

const splitName = (full = '') => {
  const parts = String(full).trim().split(/\s+/);
  return [parts[0] || '', parts.slice(1).join(' ')];
};

/**
 * Sign in or sign up with a Google ID token. Existing accounts (by Google ID, else by the
 * same verified email) sign in, with two-step sign-in if they use it. New people get
 * { needsPhone, profile } first; resending the credential with a phone creates the account.
 */
export async function googleSignIn(db, input, ctx) {
  const cfg = await googleConfig(db);
  if (!cfg) throw new HttpError(404, 'GOOGLE_DISABLED', 'Google sign-in is turned off.');
  const g = await verifyGoogleCredential(input.credential, cfg.clientId);
  if (!g.email || g.email_verified !== true)
    throw new HttpError(401, 'GOOGLE_EMAIL_UNVERIFIED', 'Your Google email isn’t verified yet.');
  const email = String(g.email).toLowerCase();

  let user =
    (await db('users').where({ google_sub: g.sub }).first()) ||
    (await db('users').where({ email }).first());
  if (user) {
    if (user.status === 'deleted') {
      await recordLogin(db, {
        userId: user.id,
        identifier: email,
        success: false,
        reason: 'deleted',
        ctx,
      });
      throw new HttpError(
        403,
        'ACCOUNT_CLOSED',
        'This account has been closed. Please contact support.',
      );
    }
    if (user.google_sub && user.google_sub !== g.sub)
      throw new HttpError(
        409,
        'GOOGLE_MISMATCH',
        'This email is linked to a different Google account. Sign in with your password.',
      );
    if (user.claim_required) throw claimRequired(user);
    const link = {};
    if (!user.google_sub) link.google_sub = g.sub;
    // Google has verified this address, so ours can be marked verified too.
    if (!user.email_verified_at) link.email_verified_at = db.fn.now();
    if (Object.keys(link).length) {
      await db('users').where({ id: user.id }).update(link);
      user = await db('users').where({ id: user.id }).first();
    }
    return afterFirstFactor(db, user, input, ctx, email);
  }

  const [given, family] = splitName(g.name);
  const profile = {
    email,
    firstName: g.given_name || given,
    lastName: g.family_name || family,
  };
  if (!input.phone) return { needsPhone: true, profile };
  if (input.acceptTerms !== true)
    throw new HttpError(422, 'VALIDATION_ERROR', 'Please accept the Terms and Privacy Policy.', {
      fields: { acceptTerms: 'You must accept the Terms and Privacy Policy' },
    });
  const firstName = input.firstName || profile.firstName;
  const lastName = input.lastName || profile.lastName;
  if (!firstName || !lastName)
    throw new HttpError(422, 'VALIDATION_ERROR', 'Enter your first and last name.', {
      fields: {
        ...(firstName ? {} : { firstName: 'Enter your first name' }),
        ...(lastName ? {} : { lastName: 'Enter your last name' }),
      },
    });
  if (await db('users').where({ phone: input.phone }).first('id'))
    throw new HttpError(409, 'PHONE_TAKEN', 'An account with this phone number already exists.', {
      fields: { phone: 'An account with this phone number already exists' },
    });
  const { referredBy, marketerId } = await resolveSignupCode(db, input.referralCode);
  // No password yet: a long random one nobody knows. "Forgot password" sets a real one.
  const userId = await createUser(db, {
    firstName: firstName.slice(0, 80),
    lastName: lastName.slice(0, 80),
    email,
    phone: input.phone,
    password: randomToken(32),
    referredBy,
    extra: marketerId ? { marketer_id: marketerId } : {},
  });
  await db('users')
    .where({ id: userId })
    .update({ google_sub: g.sub, email_verified_at: db.fn.now() });
  const created = await db('users').where({ id: userId }).first();
  const policy = await verificationPolicy(db);
  if (policy.phone) await sendVerification(db, created, 'phone').catch(() => {});
  await recordLogin(db, { userId, success: true, reason: 'google_signup', ctx });
  const session = await createSession(db, created, { ...ctx, persistent: true, staff: false });
  await touchDevice(db, created, ctx);
  return { user: created, session, created: true };
}

function lockedError(until) {
  const minutes = Math.max(1, Math.ceil((new Date(until).getTime() - Date.now()) / 60_000));
  return new HttpError(
    423,
    'ACCOUNT_LOCKED',
    `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}, or reset your password.`,
    { retryAfterMinutes: minutes },
  );
}

async function registerFailure(db, user) {
  const { maxAttempts, minutes } = await getSetting(db, 'auth.lockout');
  const failed = user.failed_login_count + 1;
  if (failed >= maxAttempts) {
    await db('users')
      .where({ id: user.id })
      .update({ failed_login_count: 0, locked_until: new Date(Date.now() + minutes * 60_000) });
  } else {
    await db('users').where({ id: user.id }).update({ failed_login_count: failed });
  }
}

async function isTrustedDevice(db, user, ctx) {
  if (!ctx.trustToken || !ctx.deviceId) return false;
  const d = await db('user_devices').where({ user_id: user.id, device_id: ctx.deviceId }).first();
  return Boolean(
    d?.trust_token_hash &&
    d.trust_token_hash === sha256(ctx.trustToken) &&
    d.trusted_until &&
    new Date(d.trusted_until).getTime() > Date.now(),
  );
}

async function touchDevice(db, user, ctx) {
  if (!ctx.deviceId) return { isNew: false };
  const existing = await db('user_devices')
    .where({ user_id: user.id, device_id: ctx.deviceId })
    .first('id');
  if (existing) {
    await db('user_devices').where({ id: existing.id }).update({ last_seen_at: db.fn.now() });
    return { isNew: false };
  }
  await db('user_devices').insert({
    user_id: user.id,
    device_id: ctx.deviceId,
    platform: ctx.platform,
    name: deviceName(ctx.userAgent, ctx.platform),
    last_seen_at: db.fn.now(),
  });
  return { isNew: true };
}

export function deviceName(ua = '', platform = 'web') {
  if (platform !== 'web') return platform === 'ios' ? 'iPhone app' : 'Android app';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Chrome\//.test(ua)
      ? 'Chrome'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Browser';
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad/.test(ua)
        ? 'iOS'
        : /Mac OS X/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : '';
  return os ? `${browser} on ${os}` : browser;
}

/** Issue the session after all factors passed. */
async function completeLogin(db, user, ctx) {
  const access = await getAccess(db, user.id);
  const session = await createSession(db, user, { ...ctx, staff: access.isStaff });
  const hadLoggedIn = Boolean(user.last_login_at);
  await db('users')
    .where({ id: user.id })
    .update({ last_login_at: db.fn.now(), locked_until: null });
  await recordLogin(db, { userId: user.id, identifier: null, success: true, ctx });
  const { isNew } = await touchDevice(db, user, ctx);
  if (isNew && hadLoggedIn) {
    const device = deviceName(ctx.userAgent, ctx.platform);
    notifyLater(
      db,
      user.id,
      {
        category: 'security',
        type: 'new_device',
        title: 'New sign-in',
        body: `Your account was signed in from ${device} (IP ${ctx.ip}). If this wasn’t you, change your password.`,
        link: '/app/settings/security',
      },
      { always: true, email: { template: 'new_device', vars: { device, ip: ctx.ip } } },
    );
  }
  if (access.isStaff) {
    await audit(
      db,
      { ip: ctx.ip, get: () => ctx.userAgent, id: ctx.requestId },
      {
        actorId: user.id,
        action: 'auth.staff_login',
        entityType: 'user',
        entityId: user.public_id,
      },
    );
  }
  return { user, session };
}

/** Second factor: TOTP, SMS code or a recovery code. */
export async function verifyMfa(db, input, ctx) {
  let claims;
  try {
    claims = await verifyMfaToken(input.mfaToken);
  } catch {
    throw new HttpError(401, 'MFA_EXPIRED', 'Your sign-in expired. Please sign in again.');
  }
  const user = await db('users')
    .where({ id: Number(claims.sub) })
    .first();
  if (!user || user.status !== 'active')
    throw new HttpError(401, 'MFA_EXPIRED', 'Your sign-in expired. Please sign in again.');
  if (user.locked_until && new Date(user.locked_until).getTime() > Date.now())
    throw lockedError(user.locked_until);

  const code = input.code.trim();
  let ok = false;
  if (/^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$/.test(code)) {
    const remaining = useRecoveryCode(user.recovery_codes, code);
    if (remaining) {
      ok = true;
      await db('users')
        .where({ id: user.id })
        .update({ recovery_codes: JSON.stringify(remaining) });
      await audit(db, null, {
        actorId: user.id,
        action: 'auth.recovery_code_used',
        entityType: 'user',
        entityId: user.public_id,
        after: { remaining: remaining.length },
      });
    }
  } else if (user.two_factor_method === 'totp') {
    const step = checkTotp(user.totp_secret_enc, code, user.email);
    if (step !== null && (user.totp_last_step == null || step > Number(user.totp_last_step))) {
      ok = true;
      await db('users').where({ id: user.id }).update({ totp_last_step: step });
    }
  } else if (user.two_factor_method === 'sms') {
    ok = await consumeCode(db, { userId: user.id, purpose: 'login_2fa', code }).then(
      () => true,
      () => false,
    );
  }

  if (!ok) {
    await registerFailure(db, user);
    await recordLogin(db, { userId: user.id, success: false, reason: '2fa_failed', ctx });
    const fresh = await db('users').where({ id: user.id }).first('locked_until');
    if (fresh.locked_until) throw lockedError(fresh.locked_until);
    throw new HttpError(400, 'CODE_INVALID', 'That code is incorrect.');
  }
  await db('users').where({ id: user.id }).update({ failed_login_count: 0 });

  const result = await completeLogin(db, user, { ...ctx, persistent: Boolean(claims.rem) });
  if (input.rememberDevice && ctx.deviceId) {
    const trustToken = randomToken(32);
    await db('user_devices')
      .where({ user_id: user.id, device_id: ctx.deviceId })
      .update({
        trust_token_hash: sha256(trustToken),
        trusted_until: new Date(Date.now() + 30 * 864e5),
      });
    result.trustToken = trustToken;
  }
  return result;
}

export async function resendLoginCode(db, mfaToken) {
  let claims;
  try {
    claims = await verifyMfaToken(mfaToken);
  } catch {
    throw new HttpError(401, 'MFA_EXPIRED', 'Your sign-in expired. Please sign in again.');
  }
  const user = await db('users')
    .where({ id: Number(claims.sub) })
    .first();
  if (!user || user.two_factor_method !== 'sms')
    throw new HttpError(400, 'NOT_SMS', 'SMS codes aren’t enabled for this account.');
  const { code, resendIn } = await issueCode(db, {
    userId: user.id,
    channel: 'sms',
    destination: user.phone,
    purpose: 'login_2fa',
  });
  deliver(sendSms(user.phone, 'login_2fa', { code }), 'login_2fa');
  return { destination: maskPhone(user.phone), resendIn };
}

// ── Password reset ──────────────────────────────────────────────────────────

/** Always succeeds from the caller's view (no account enumeration). */
export async function forgotPassword(db, email) {
  const user = await db('users').where({ email, status: 'active' }).first();
  if (!user) {
    await dummyVerify('x'); // similar timing either way
    return;
  }
  try {
    const { code: token } = await issueCode(db, {
      userId: user.id,
      channel: 'email',
      destination: user.email,
      purpose: 'password_reset',
      ttlMinutes: 30,
      long: true,
    });
    const url = `${env.APP_URL}/reset-password?token=${encodeURIComponent(token)}`;
    deliverOrQueue(
      db,
      user.id,
      'password_reset',
      sendEmail(user.email, 'password_reset', { url, name: user.first_name }),
    );
  } catch (err) {
    if (!(err instanceof HttpError)) throw err; // swallow cooldown/limit silently
  }
}

export async function resetPassword(db, { token, password }) {
  const row = await consumeResetToken(db, token);
  if (!row)
    throw new HttpError(
      400,
      'RESET_INVALID',
      'This reset link is invalid or has expired. Request a new one.',
    );
  const user = await db('users').where({ id: row.user_id }).first();
  await db('users')
    .where({ id: user.id })
    .update({
      password_hash: await hashSecret(password),
      failed_login_count: 0,
      locked_until: null,
      token_version: user.token_version + 1,
      // The reset link went to their email, which confirms an imported account too. Without
      // a phone number they still finish on "Welcome back", which asks for one.
      ...(user.claim_required && user.phone
        ? {
            claim_required: false,
            claimed_at: db.fn.now(),
            email_verified_at: user.email_verified_at || db.fn.now(),
          }
        : {}),
    });
  await revokeAllSessions(db, user.id, { reason: 'password_reset' });
  await audit(db, null, {
    actorId: user.id,
    action: 'auth.password_reset',
    entityType: 'user',
    entityId: user.public_id,
  });
  deliver(sendEmail(user.email, 'password_changed', { name: user.first_name }), 'password_changed');
}

// ── Welcome back (customers imported from the old app) ──────────────────────

async function findClaimable(db, identifier) {
  const user = await findByIdentifier(db, identifier.trim().toLowerCase());
  if (!user || !user.claim_required || user.status !== 'active') return null;
  return user;
}

const NOT_CLAIMABLE = () =>
  new HttpError(
    404,
    'CLAIM_NOT_FOUND',
    'We couldn’t find an account waiting to be confirmed. Try signing in or creating an account.',
  );

/** Send the 6-digit code to the email on file (and by SMS when we have their phone). */
export async function startClaim(db, { identifier, haveCode }) {
  const user = await findClaimable(db, identifier);
  if (!user) {
    await dummyVerify('x');
    throw NOT_CLAIMABLE();
  }
  const reply = {
    email: maskEmail(user.email),
    phone: user.phone ? maskPhone(user.phone) : null,
    needsPhone: !user.phone,
  };
  // "I already have a code" (e.g. from an email that arrived late): go straight to entering it.
  if (haveCode) return { ...reply, resendIn: 0 };
  const { code, resendIn } = await issueCode(db, {
    userId: user.id,
    channel: 'email',
    destination: user.email,
    purpose: 'claim_account',
    ttlMinutes: 15,
  });
  deliverOrQueue(
    db,
    user.id,
    'claim_account',
    sendEmail(user.email, 'claim_account', { code, name: user.first_name }),
  );
  if (user.phone) deliver(sendSms(user.phone, 'claim_account', { code }), 'claim_account');
  return { ...reply, resendIn };
}

/** Check the code, set the password (and phone), and sign them in. */
export async function confirmClaim(db, input, ctx) {
  const user = await findClaimable(db, input.identifier);
  if (!user) throw NOT_CLAIMABLE();
  const ok = await consumeCode(db, { userId: user.id, purpose: 'claim_account', code: input.code });
  if (!ok)
    throw new HttpError(400, 'CODE_INVALID', 'That code is wrong or has expired.', {
      fields: { code: 'That code is wrong or has expired' },
    });
  let phone = user.phone;
  if (!phone) {
    if (!input.phone)
      throw new HttpError(422, 'VALIDATION_ERROR', 'Enter your phone number.', {
        fields: { phone: 'Enter your phone number' },
      });
    if (await db('users').where({ phone: input.phone }).whereNot({ id: user.id }).first('id'))
      throw new HttpError(409, 'PHONE_TAKEN', 'An account with this phone number already exists.', {
        fields: { phone: 'An account with this phone number already exists' },
      });
    phone = input.phone;
  }
  await db('users')
    .where({ id: user.id })
    .update({
      password_hash: await hashSecret(input.password),
      phone,
      claim_required: false,
      claimed_at: db.fn.now(),
      email_verified_at: user.email_verified_at || db.fn.now(),
      terms_accepted_at: db.fn.now(),
      failed_login_count: 0,
      locked_until: null,
    });
  await audit(db, null, {
    actorId: user.id,
    action: 'auth.account_claimed',
    entityType: 'user',
    entityId: user.public_id,
  });
  const fresh = await db('users').where({ id: user.id }).first();
  return {
    user: fresh,
    ...(await completeLogin(db, fresh, { ...ctx, persistent: input.remember })),
  };
}
