import express from 'express';
import { z } from 'zod';
import {
  changePasswordSchema,
  setPinSchema,
  changePinSchema,
  resetPinSchema,
  totpEnableSchema,
  disable2faSchema,
  verifyCodeSchema,
  maskPhone,
} from '@nine/shared';
import { HttpError } from '../lib/errors.js';
import { hashSecret, verifySecret } from '../lib/passwords.js';
import { logger } from '../lib/logger.js';
import { requireAuth, requireVerified } from '../middleware/auth.js';
import { makeLimiter } from './limits.js';
import { listSessions, revokeSession, revokeAllSessions } from '../auth/sessions.js';
import { createTotpSecret, checkTotp, generateRecoveryCodes } from '../auth/totp.js';
import { issueCode, consumeCode } from '../auth/codes.js';
import { setPin, verifyPin } from '../auth/pin.js';
import { audit } from '../auth/audit.js';
import { getAccess, serializeUser } from '../auth/users.js';
import { deviceName } from '../auth/service.js';
import { deviceId, isMobile } from '../auth/transport.js';
import { sendEmail, sendSms } from '../messaging/index.js';
import { getSetting } from '../services/settings.js';
import { notifyLater } from '../notifications/index.js';
import {
  addPasskey,
  listPasskeys,
  pageOrigin,
  registrationOptions,
  removePasskey,
} from '../auth/passkeys.js';

const deliver = (p, what) =>
  p.catch((err) => logger.warn({ what, err: err.message }, 'message delivery failed'));

/** Signed-in account security: password, sessions, 2FA, PIN, login history. */
export function accountRouter({ db, limits }) {
  const r = express.Router();
  r.use('/account', requireAuth);
  const sensitive = makeLimiter('sensitive', limits);

  const fresh = (id) => db('users').where({ id }).first();
  const checkPassword = async (user, password) => {
    if (!(await verifySecret(user.password_hash, password))) {
      throw new HttpError(400, 'PASSWORD_INVALID', 'Your password is incorrect.', {
        fields: { password: 'Incorrect password' },
      });
    }
  };
  /** Verify a code from the user's current second factor (TOTP, or an SMS code sent earlier). */
  const checkSecondFactor = async (user, code) => {
    if (user.two_factor_method === 'totp') {
      const step = checkTotp(user.totp_secret_enc, code, user.email);
      if (step === null || (user.totp_last_step != null && step <= Number(user.totp_last_step))) {
        throw new HttpError(400, 'CODE_INVALID', 'That code is incorrect.');
      }
      await db('users').where({ id: user.id }).update({ totp_last_step: step });
    } else if (user.two_factor_method === 'sms') {
      await consumeCode(db, { userId: user.id, purpose: 'mfa_setup', code });
    }
  };

  // ── Password ───────────────────────────────────────────────────────────────
  r.post('/account/password', sensitive, async (req, res) => {
    const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
    await checkPassword(req.user, currentPassword).catch(() => {
      throw new HttpError(400, 'PASSWORD_INVALID', 'Your current password is incorrect.', {
        fields: { currentPassword: 'Incorrect password' },
      });
    });
    if (currentPassword === newPassword) {
      throw new HttpError(422, 'PASSWORD_SAME', 'Choose a password you haven’t used here.', {
        fields: { newPassword: 'Must differ from your current password' },
      });
    }
    await db('users')
      .where({ id: req.user.id })
      .update({ password_hash: await hashSecret(newPassword) });
    const revoked = await revokeAllSessions(db, req.user.id, {
      except: req.sessionId,
      reason: 'password_change',
    });
    await audit(db, req, {
      action: 'account.password_change',
      entityType: 'user',
      entityId: req.user.public_id,
      after: { otherSessionsRevoked: revoked },
    });
    deliver(
      sendEmail(req.user.email, 'password_changed', { name: req.user.first_name }),
      'password_changed',
    );
    res.json({
      message: 'Password changed. Other devices have been signed out.',
      otherSessionsRevoked: revoked,
    });
  });

  // ── Sessions & devices ────────────────────────────────────────────────────
  r.get('/account/sessions', async (req, res) => {
    const sessions = await listSessions(db, req.user.id);
    res.json({
      sessions: sessions.map((s) => ({
        ...s,
        device: deviceName(s.userAgent || '', s.platform),
        current: s.id === req.sessionId,
      })),
    });
  });

  r.delete('/account/sessions/:id', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const n = await revokeSession(db, req.user.id, id, 'revoked_by_user'); // scoped to user → no IDOR
    if (!n) throw new HttpError(404, 'NOT_FOUND', 'Session not found.');
    await audit(db, req, { action: 'account.session_revoke', entityType: 'session', entityId: id });
    res.status(204).end();
  });

  r.post('/account/sessions/revoke-others', async (req, res) => {
    const n = await revokeAllSessions(db, req.user.id, {
      except: req.sessionId,
      reason: 'revoked_by_user',
    });
    await audit(db, req, {
      action: 'account.sessions_revoke_others',
      entityType: 'user',
      entityId: req.user.public_id,
      after: { count: n },
    });
    res.json({ revoked: n });
  });

  r.get('/account/login-history', async (req, res) => {
    const rows = await db('login_history')
      .where({ user_id: req.user.id })
      .orderBy('id', 'desc')
      .limit(20)
      .select('success', 'reason', 'ip', 'user_agent', 'platform', 'created_at');
    res.json({
      items: rows.map((r) => ({
        success: Boolean(r.success),
        reason: r.reason,
        ip: r.ip,
        device: deviceName(r.user_agent || '', r.platform),
        at: r.created_at,
      })),
    });
  });

  // ── Two-factor ────────────────────────────────────────────────────────────
  r.post('/account/2fa/totp/setup', sensitive, async (req, res) => {
    if (req.user.two_factor_method !== 'none') {
      throw new HttpError(
        409,
        'MFA_ALREADY_ENABLED',
        'Two-factor is already on. Turn it off first to switch methods.',
      );
    }
    const { secret, otpauthUrl, qrDataUrl, encrypted } = await createTotpSecret(req.user.email);
    await db('users')
      .where({ id: req.user.id })
      .update({ totp_secret_enc: encrypted, totp_last_step: null });
    res.set('Cache-Control', 'no-store').json({ secret, otpauthUrl, qrDataUrl });
  });

  r.post('/account/2fa/totp/enable', sensitive, async (req, res) => {
    const { code } = totpEnableSchema.parse(req.body);
    const user = await fresh(req.user.id);
    if (user.two_factor_method !== 'none')
      throw new HttpError(409, 'MFA_ALREADY_ENABLED', 'Two-factor is already on.');
    if (!user.totp_secret_enc) throw new HttpError(400, 'MFA_SETUP_REQUIRED', 'Start setup first.');
    const step = checkTotp(user.totp_secret_enc, code, user.email);
    if (step === null)
      throw new HttpError(
        400,
        'CODE_INVALID',
        'That code is incorrect. Check your authenticator app’s time.',
      );
    const { codes, hashes } = generateRecoveryCodes();
    await db('users')
      .where({ id: user.id })
      .update({
        two_factor_method: 'totp',
        totp_last_step: step,
        recovery_codes: JSON.stringify(hashes),
      });
    await audit(db, req, {
      action: 'account.2fa_enable',
      entityType: 'user',
      entityId: user.public_id,
      after: { method: 'totp' },
    });
    res.set('Cache-Control', 'no-store').json({ method: 'totp', recoveryCodes: codes });
  });

  // Sends a code used to enrol SMS 2FA, or to confirm turning SMS 2FA off.
  r.post('/account/2fa/sms/send', sensitive, async (req, res) => {
    if (!req.user.phone_verified_at)
      throw new HttpError(400, 'PHONE_UNVERIFIED', 'Verify your phone number first.');
    const { code, resendIn } = await issueCode(db, {
      userId: req.user.id,
      channel: 'sms',
      destination: req.user.phone,
      purpose: 'mfa_setup',
    });
    deliver(sendSms(req.user.phone, 'mfa_setup', { code }), 'mfa_setup');
    res.status(202).json({ destination: maskPhone(req.user.phone), resendIn });
  });

  r.post('/account/2fa/sms/enable', sensitive, async (req, res) => {
    const { code } = verifyCodeSchema.parse(req.body);
    if (req.user.two_factor_method !== 'none')
      throw new HttpError(409, 'MFA_ALREADY_ENABLED', 'Two-factor is already on.');
    await consumeCode(db, { userId: req.user.id, purpose: 'mfa_setup', code });
    const { codes, hashes } = generateRecoveryCodes();
    await db('users')
      .where({ id: req.user.id })
      .update({ two_factor_method: 'sms', recovery_codes: JSON.stringify(hashes) });
    await audit(db, req, {
      action: 'account.2fa_enable',
      entityType: 'user',
      entityId: req.user.public_id,
      after: { method: 'sms' },
    });
    res.set('Cache-Control', 'no-store').json({ method: 'sms', recoveryCodes: codes });
  });

  r.post('/account/2fa/disable', sensitive, async (req, res) => {
    const { password, code } = disable2faSchema.parse(req.body);
    const user = await fresh(req.user.id);
    if (user.two_factor_method === 'none')
      throw new HttpError(409, 'MFA_NOT_ENABLED', 'Two-factor isn’t on.');
    if ((await getAccess(db, user.id)).isStaff && (await getSetting(db, 'auth.staffRequire2fa'))) {
      throw new HttpError(403, 'MFA_REQUIRED_FOR_STAFF', 'Staff accounts must keep two-factor on.');
    }
    await checkPassword(user, password);
    await checkSecondFactor(user, code);
    await db('users').where({ id: user.id }).update({
      two_factor_method: 'none',
      totp_secret_enc: null,
      totp_last_step: null,
      recovery_codes: null,
    });
    await db('user_devices')
      .where({ user_id: user.id })
      .update({ trust_token_hash: null, trusted_until: null });
    await audit(db, req, {
      action: 'account.2fa_disable',
      entityType: 'user',
      entityId: user.public_id,
    });
    res.json({ method: 'none' });
  });

  r.post('/account/2fa/recovery-codes', sensitive, async (req, res) => {
    const { password } = z.object({ password: z.string().min(1).max(128) }).parse(req.body);
    const user = await fresh(req.user.id);
    if (user.two_factor_method === 'none')
      throw new HttpError(409, 'MFA_NOT_ENABLED', 'Two-factor isn’t on.');
    await checkPassword(user, password);
    const { codes, hashes } = generateRecoveryCodes();
    await db('users')
      .where({ id: user.id })
      .update({ recovery_codes: JSON.stringify(hashes) });
    await audit(db, req, {
      action: 'account.recovery_codes_regenerate',
      entityType: 'user',
      entityId: user.public_id,
    });
    res.set('Cache-Control', 'no-store').json({ recoveryCodes: codes });
  });

  // ── Transaction PIN ───────────────────────────────────────────────────────
  const verified = requireVerified({ db });

  r.post('/account/pin', verified, sensitive, async (req, res) => {
    const { pin, password } = setPinSchema.parse(req.body);
    if (await db('transaction_pins').where({ user_id: req.user.id }).first('user_id')) {
      throw new HttpError(
        409,
        'PIN_ALREADY_SET',
        'You already have a PIN. Change or reset it instead.',
      );
    }
    await checkPassword(req.user, password);
    await setPin(db, req.user.id, pin);
    await audit(db, req, {
      action: 'account.pin_set',
      entityType: 'user',
      entityId: req.user.public_id,
    });
    res.status(201).json({ hasPin: true });
  });

  r.put('/account/pin', verified, sensitive, async (req, res) => {
    const { currentPin, pin } = changePinSchema.parse(req.body);
    await verifyPin(db, req.user.id, currentPin);
    await setPin(db, req.user.id, pin);
    await audit(db, req, {
      action: 'account.pin_change',
      entityType: 'user',
      entityId: req.user.public_id,
    });
    res.json({ hasPin: true });
  });

  r.post('/account/pin/reset/send', verified, sensitive, async (req, res) => {
    const { code, resendIn } = await issueCode(db, {
      userId: req.user.id,
      channel: 'sms',
      destination: req.user.phone,
      purpose: 'pin_reset',
    });
    deliver(sendSms(req.user.phone, 'pin_reset', { code }), 'pin_reset');
    res.status(202).json({ destination: maskPhone(req.user.phone), resendIn });
  });

  r.post('/account/pin/reset', verified, sensitive, async (req, res) => {
    const { code, pin } = resetPinSchema.parse(req.body);
    await consumeCode(db, { userId: req.user.id, purpose: 'pin_reset', code });
    await setPin(db, req.user.id, pin);
    await audit(db, req, {
      action: 'account.pin_reset',
      entityType: 'user',
      entityId: req.user.public_id,
    });
    res.json({ hasPin: true });
  });

  // ── Push notifications (mobile apps) ────────────────────────────────────────────
  // The token belongs to this install (X-Device-Id). Pushes go only to devices that still
  // have a signed-in session; signing out clears the token.
  const pushBody = z.object({
    token: z
      .string()
      .trim()
      .min(20)
      .max(255)
      .regex(/^[A-Za-z0-9_:.-]+$/, 'Invalid token'),
    platform: z.enum(['ios', 'android']),
  });
  r.put('/account/push-token', async (req, res) => {
    const device = deviceId(req, res);
    if (!isMobile(req) || !device)
      throw new HttpError(400, 'DEVICE_REQUIRED', 'Push notifications need the mobile app.');
    const { token, platform } = pushBody.parse(req.body);
    // A token follows the phone: if someone else signed in on it before, it's theirs no more.
    await db('user_devices')
      .where({ push_token: token })
      .whereNot((w) => w.where({ user_id: req.user.id, device_id: device }))
      .update({ push_token: null, push_token_at: null });
    const now = new Date();
    const n = await db('user_devices')
      .where({ user_id: req.user.id, device_id: device })
      .update({ push_token: token, push_token_at: now, platform, last_seen_at: now });
    if (!n)
      await db('user_devices').insert({
        user_id: req.user.id,
        device_id: device,
        platform,
        push_token: token,
        push_token_at: now,
        last_seen_at: now,
      });
    res.status(204).end();
  });
  r.delete('/account/push-token', async (req, res) => {
    const device = deviceId(req, res);
    if (device)
      await db('user_devices')
        .where({ user_id: req.user.id, device_id: device })
        .update({ push_token: null, push_token_at: null });
    res.status(204).end();
  });

  r.get('/account/me', async (req, res) => {
    res.json({ user: await serializeUser(db, req.user) });
  });

  // ── Passkeys (fingerprint / face / device PIN sign-in on the website) ────
  r.get('/account/passkeys', async (req, res) => {
    const user = await fresh(req.user.id);
    res.set('Cache-Control', 'no-store').json({
      items: await listPasskeys(db, user),
      // Accounts made with Google may have no password to confirm.
      passwordRequired: Boolean(user.password_hash),
    });
  });

  // Adding one lets the account be opened without the password, so the password is asked first.
  r.post('/account/passkeys/options', sensitive, async (req, res) => {
    const { password } = z.object({ password: z.string().max(200).default('') }).parse(req.body);
    const user = await fresh(req.user.id);
    if (user.password_hash) await checkPassword(user, password);
    res.set('Cache-Control', 'no-store').json(await registrationOptions(db, user, pageOrigin(req)));
  });

  r.post('/account/passkeys', sensitive, async (req, res) => {
    const input = z
      .object({
        name: z.string().trim().max(80).optional(),
        response: z.object({ id: z.string().max(700) }).passthrough(),
      })
      .parse(req.body);
    const name = input.name || deviceName(req.get('user-agent') || '', 'web');
    const passkey = await addPasskey(
      db,
      req.user,
      { response: input.response, name },
      pageOrigin(req),
    );
    await audit(db, req, {
      action: 'account.passkey_add',
      entityType: 'user',
      entityId: req.user.public_id,
      after: { passkey: passkey.id, name: passkey.name },
    });
    notifyLater(
      db,
      req.user.id,
      {
        category: 'security',
        type: 'passkey_added',
        title: 'New passkey on your account',
        body: `A passkey (${passkey.name}) can now sign in to your account. If this wasn’t you, remove it in Security and change your password.`,
        link: '/app/settings/security',
      },
      { always: true },
    );
    res.status(201).json({ passkey });
  });

  r.delete('/account/passkeys/:id', sensitive, async (req, res) => {
    const passkey = await removePasskey(db, req.user, String(req.params.id).slice(0, 40));
    await audit(db, req, {
      action: 'account.passkey_remove',
      entityType: 'user',
      entityId: req.user.public_id,
      before: { passkey: passkey.id, name: passkey.name },
    });
    res.json({ ok: true });
  });

  return r;
}
