import { env } from '../config/env.js';
import { randomToken } from '../lib/crypto.js';
import { REFRESH_TTL_DAYS } from './sessions.js';
import { ACCESS_TTL_SECONDS } from '../lib/jwt.js';

/**
 * Web uses httpOnly cookies (+ double-submit CSRF token); mobile apps send
 * `X-Client: mobile` and receive tokens in the JSON body (kept in Keychain/Keystore).
 */
export const COOKIES = {
  access: 'nine_at',
  refresh: 'nine_rt',
  csrf: 'nine_csrf',
  device: 'nine_did',
  trust: 'nine_td',
  hint: 'nine_s', // readable "has a session" flag so the SPA skips /auth/me for visitors
};
export const AUTH_COOKIE_PATH = '/api';
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

const base = { httpOnly: true, secure: env.isProd, sameSite: 'lax' };

export const isMobile = (req) => req.get('x-client') === 'mobile';

export function clientPlatform(req) {
  if (!isMobile(req)) return 'web';
  const p = String(req.get('x-platform') || '').toLowerCase();
  return p === 'ios' ? 'ios' : 'android';
}

/** Stable per-browser device id (cookie) or the app-provided X-Device-Id. */
export function deviceId(req, res) {
  if (isMobile(req)) {
    const id = String(req.get('x-device-id') || '');
    return /^[A-Za-z0-9_-]{8,64}$/.test(id) ? id : null;
  }
  let id = req.cookies?.[COOKIES.device];
  if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
    id = randomToken(18);
    res.cookie(COOKIES.device, id, { ...base, path: '/', maxAge: 400 * 864e5 });
  }
  return id;
}

export function ensureCsrfCookie(req, res, { renew = false } = {}) {
  let token = req.cookies?.[COOKIES.csrf];
  if (renew || !token || token.length < 20) {
    token = randomToken(24);
    res.cookie(COOKIES.csrf, token, { ...base, httpOnly: false, path: '/' });
  }
  return token;
}

/** Deliver a new session: cookies for web, JSON for mobile. Returns the body fragment. */
export function deliverSession(req, res, session) {
  if (isMobile(req)) {
    return {
      tokens: {
        accessToken: session.accessToken,
        refreshToken: session.refreshToken,
        expiresIn: session.expiresIn,
      },
    };
  }
  res.cookie(COOKIES.access, session.accessToken, {
    ...base,
    path: AUTH_COOKIE_PATH,
    maxAge: ACCESS_TTL_SECONDS * 1000,
  });
  res.cookie(COOKIES.refresh, session.refreshToken, {
    ...base,
    path: REFRESH_COOKIE_PATH,
    ...(session.persistent ? { maxAge: REFRESH_TTL_DAYS * 864e5 } : {}), // else: browser session
  });
  res.cookie(COOKIES.hint, '1', {
    ...base,
    httpOnly: false,
    path: '/',
    ...(session.persistent ? { maxAge: REFRESH_TTL_DAYS * 864e5 } : {}),
  });
  ensureCsrfCookie(req, res);
  return {};
}

export function clearSessionCookies(res) {
  res.clearCookie(COOKIES.access, { ...base, path: AUTH_COOKIE_PATH });
  res.clearCookie(COOKIES.refresh, { ...base, path: REFRESH_COOKIE_PATH });
  res.clearCookie(COOKIES.hint, { ...base, httpOnly: false, path: '/' });
}

export function presentedRefreshToken(req) {
  return isMobile(req) ? req.body?.refreshToken : req.cookies?.[COOKIES.refresh];
}

export function setTrustCookie(res, token) {
  res.cookie(COOKIES.trust, token, { ...base, path: REFRESH_COOKIE_PATH, maxAge: 30 * 864e5 });
}

export function presentedTrustToken(req) {
  return isMobile(req) ? req.get('x-device-trust') : req.cookies?.[COOKIES.trust];
}
