import express from 'express';
import {
  signupSchema,
  googleSignInSchema,
  loginSchema,
  mfaVerifySchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  verifyCodeSchema,
  claimStartSchema,
  claimConfirmSchema,
} from '@nine/shared';
import { z } from 'zod';
import { HttpError } from '../lib/errors.js';
import { sha256 } from '../lib/crypto.js';
import { signAccessToken } from '../lib/jwt.js';
import { requireAuth } from '../middleware/auth.js';
import { makeLimiter } from './limits.js';
import * as auth from '../auth/service.js';
import { rotateRefreshToken, revokeSession } from '../auth/sessions.js';
import { loginOptions, pageOrigin, verifyLogin } from '../auth/passkeys.js';
import { serializeUser, getAccess } from '../auth/users.js';
import { audit } from '../auth/audit.js';
import { getSetting } from '../services/settings.js';
import { captchaConfig } from '../auth/captcha.js';
import {
  clientPlatform,
  deviceId,
  deliverSession,
  clearSessionCookies,
  presentedRefreshToken,
  presentedTrustToken,
  setTrustCookie,
  ensureCsrfCookie,
  isMobile,
} from '../auth/transport.js';

const ctxOf = (req, res) => ({
  ip: req.ip,
  userAgent: req.get('user-agent') || '',
  platform: clientPlatform(req),
  deviceId: deviceId(req, res),
  trustToken: presentedTrustToken(req),
  requestId: req.id,
});

export function authRouter({ db, limits }) {
  const r = express.Router();
  const me = (user) => serializeUser(db, user);

  /** CSRF cookie for the web client (also set whenever a session is issued). */
  r.get('/auth/csrf', (req, res) => {
    res
      .set('Cache-Control', 'no-store')
      .json({ csrfToken: ensureCsrfCookie(req, res, { renew: req.query.renew === '1' }) });
  });

  r.get('/auth/config', async (_req, res) => {
    res.json({
      captchaSiteKey: (await captchaConfig(db)).siteKey,
      requireEmailVerification: await getSetting(db, 'auth.requireEmailVerification'),
      requirePhoneVerification: await getSetting(db, 'auth.requirePhoneVerification'),
      google: await auth.googleConfig(db),
    });
  });

  r.post('/auth/signup', makeLimiter('signup', limits), async (req, res) => {
    const input = signupSchema.parse(req.body);
    const { user, session } = await auth.signup(db, input, ctxOf(req, res));
    res.status(201).json({ user: await me(user), ...deliverSession(req, res, session) });
  });

  r.post('/auth/login', makeLimiter('login', limits), async (req, res) => {
    const input = loginSchema.parse(req.body);
    const result = await auth.login(db, input, ctxOf(req, res));
    if (result.mfa) return res.json({ mfaRequired: true, ...result.mfa });
    res.json({ user: await me(result.user), ...deliverSession(req, res, result.session) });
  });

  // "Welcome back" for customers brought over from the old app.
  r.post('/auth/claim/start', makeLimiter('forgot', limits), async (req, res) => {
    res.status(202).json(await auth.startClaim(db, claimStartSchema.parse(req.body)));
  });

  r.post('/auth/claim/confirm', makeLimiter('login', limits), async (req, res) => {
    const input = claimConfirmSchema.parse(req.body);
    const result = await auth.confirmClaim(db, input, ctxOf(req, res));
    res.json({ user: await me(result.user), ...deliverSession(req, res, result.session) });
  });

  r.post('/auth/google', makeLimiter('login', limits), async (req, res) => {
    const input = googleSignInSchema.parse(req.body);
    const result = await auth.googleSignIn(db, input, ctxOf(req, res));
    if (result.needsPhone) return res.json({ needsPhone: true, profile: result.profile });
    if (result.mfa) return res.json({ mfaRequired: true, ...result.mfa });
    res
      .status(result.created ? 201 : 200)
      .json({ user: await me(result.user), ...deliverSession(req, res, result.session) });
  });

  // Passkey sign-in: options (a one-use challenge), then the signed response from the browser.
  r.post('/auth/passkey/options', makeLimiter('login', limits), async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await loginOptions(db, pageOrigin(req)));
  });

  r.post('/auth/passkey/login', makeLimiter('login', limits), async (req, res) => {
    const { response, remember } = z
      .object({
        response: z.object({ id: z.string().max(700) }).passthrough(),
        remember: z.boolean().default(true),
      })
      .parse(req.body);
    const user = await verifyLogin(db, response, pageOrigin(req));
    const result = await auth.passkeySignIn(db, user, { remember }, ctxOf(req, res));
    if (result.mfa) return res.json({ mfaRequired: true, ...result.mfa });
    res.json({ user: await me(result.user), ...deliverSession(req, res, result.session) });
  });

  r.post('/auth/2fa/verify', makeLimiter('otp', limits), async (req, res) => {
    const input = mfaVerifySchema.parse(req.body);
    const result = await auth.verifyMfa(db, input, ctxOf(req, res));
    const body = { user: await me(result.user), ...deliverSession(req, res, result.session) };
    if (result.trustToken) {
      if (isMobile(req)) body.deviceTrustToken = result.trustToken;
      else setTrustCookie(res, result.trustToken);
    }
    res.json(body);
  });

  r.post('/auth/2fa/resend', makeLimiter('otp', limits), async (req, res) => {
    const { mfaToken } = z.object({ mfaToken: z.string().min(10).max(2048) }).parse(req.body);
    res.json(await auth.resendLoginCode(db, mfaToken));
  });

  r.post('/auth/refresh', makeLimiter('refresh', limits), async (req, res) => {
    const result = await rotateRefreshToken(db, presentedRefreshToken(req), {
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });
    if (!result.ok) {
      if (result.reason === 'reuse_detected') {
        await audit(db, req, {
          actorId: result.userId,
          action: 'auth.refresh_reuse_detected',
          entityType: 'session',
          entityId: result.sessionId,
        });
      }
      if (result.reason !== 'stale') clearSessionCookies(res);
      throw new HttpError(
        401,
        result.reason === 'stale' ? 'REFRESH_STALE' : 'SESSION_EXPIRED',
        'Your session has ended. Please sign in again.',
      );
    }
    const { isStaff } = await getAccess(db, result.user.id);
    const accessToken = await signAccessToken({
      userId: result.user.id,
      sessionId: result.sessionId,
      tokenVersion: result.user.token_version,
      staff: isStaff,
    });
    res.set('Cache-Control', 'no-store').json({
      ok: true,
      ...deliverSession(req, res, {
        accessToken,
        refreshToken: result.refreshToken,
        persistent: result.persistent,
        expiresIn: 900,
      }),
    });
  });

  r.post('/auth/logout', async (req, res) => {
    if (req.user) {
      await revokeSession(db, req.user.id, req.sessionId, 'logout');
      // This phone stops getting pushes for the account that signed out.
      const device = isMobile(req) && deviceId(req, res);
      if (device)
        await db('user_devices')
          .where({ user_id: req.user.id, device_id: device })
          .update({ push_token: null, push_token_at: null });
    } else {
      // Access token expired: end the session the refresh token belongs to.
      const rt = presentedRefreshToken(req);
      const row =
        rt &&
        (await db('refresh_tokens')
          .where({ token_hash: sha256(rt) })
          .first('user_id', 'session_id'));
      if (row) await revokeSession(db, row.user_id, row.session_id, 'logout');
    }
    clearSessionCookies(res);
    res.status(204).end();
  });

  r.get('/auth/me', requireAuth, async (req, res) => {
    res.set('Cache-Control', 'no-store').json({ user: await me(req.user) });
  });

  // Email / phone verification (signed-in, unverified users)
  for (const kind of ['email', 'phone']) {
    r.post(
      `/auth/verify/${kind}/send`,
      requireAuth,
      makeLimiter('otp', limits),
      async (req, res) => {
        res.status(202).json(await auth.sendVerification(db, req.user, kind));
      },
    );
    r.post(`/auth/verify/${kind}`, requireAuth, makeLimiter('otp', limits), async (req, res) => {
      const { code } = verifyCodeSchema.parse(req.body);
      await auth.confirmVerification(db, req.user, kind, code);
      const user = await db('users').where({ id: req.user.id }).first();
      res.json({ user: await me(user) });
    });
  }

  r.post('/auth/password/forgot', makeLimiter('forgot', limits), async (req, res) => {
    const { email } = forgotPasswordSchema.parse(req.body);
    await auth.forgotPassword(db, email);
    res
      .status(202)
      .json({ message: 'If an account exists for that email, we’ve sent a reset link.' });
  });

  r.post('/auth/password/reset', makeLimiter('forgot', limits), async (req, res) => {
    await auth.resetPassword(db, resetPasswordSchema.parse(req.body));
    clearSessionCookies(res);
    res.json({ message: 'Password updated. Please sign in with your new password.' });
  });

  return r;
}
