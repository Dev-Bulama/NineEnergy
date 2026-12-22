import pino from 'pino';
import { env } from '../config/env.js';

/** Paths that must never reach the logs (PINs, tokens, secrets, card data). */
/** Query values that must never reach a log line (reset links, verify links, signed URLs). */
const SECRET_QUERY = /token|code|key|secret|sig|signature|password|otp|pin/i;
export function redactUrl(url = '') {
  const q = url.indexOf('?');
  if (q < 0) return url;
  const params = new URLSearchParams(url.slice(q + 1));
  for (const k of [...params.keys()]) if (SECRET_QUERY.test(k)) params.set(k, 'REDACTED');
  return `${url.slice(0, q)}?${params}`;
}

export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["api-key"]',
  'req.headers["secret-key"]',
  'req.headers["public-key"]',
  '*.password',
  '*.pin',
  '*.token',
  '*.secret',
  '*.secretKey',
  '*.apiKey',
  '*.cardNumber',
  // One-time codes travel in request bodies (never logged) as `code`; error codes such as
  // EAUTH or ER_ACCESS_DENIED_ERROR use the same name and must stay readable.
  'body.code',
  'req.body.code',
  '*.otp',
  '*.currentPin',
  '*.newPassword',
  '*.currentPassword',
  '*.accessToken',
  '*.refreshToken',
  '*.mfaToken',
  '*.captchaToken',
  'req.headers["x-device-trust"]',
  'req.headers["x-csrf-token"]',
  'req.headers["x-api-key"]',
  '*.webhookSecret',
  '*.signingSecret',
  'res.headers["set-cookie"]',
];

export const logger = pino({
  level: env.isTest ? 'silent' : env.LOG_LEVEL,
  redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
  base: { service: 'nine-api' },
  ...(env.NODE_ENV === 'development'
    ? { transport: { target: 'pino-pretty', options: { colorize: true } } }
    : {}),
});
