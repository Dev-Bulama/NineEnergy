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

/**
 * Errors are logged through this allow-list, never as raw objects: knex puts the SQL with its
 * bound values (password hashes, tokens, emails) into `err.message`, and mysql2 adds `err.sql`.
 * Kept: the type, the driver's own message with quoted values masked, the error codes, the
 * network endpoint and the stack frames. Dropped: SQL, bindings and anything else attached.
 */
const maskQuoted = (s) =>
  String(s)
    .replace(/'[^']*'/g, "'…'")
    .slice(0, 300);
export function serializeErr(err) {
  if (!err || typeof err !== 'object') return err;
  const sqlish =
    'sqlMessage' in err ||
    'sql' in err ||
    /^(select|insert|update|delete|with)\b/i.test(err.message || '');
  const message = err.sqlMessage
    ? maskQuoted(err.sqlMessage)
    : sqlish
      ? maskQuoted(String(err.message).split(' - ').pop())
      : String(err.message ?? '').slice(0, 500);
  const out = { type: err.name || err.constructor?.name || 'Error', message };
  for (const k of ['code', 'errno', 'sqlState', 'syscall', 'address', 'port', 'fatal', 'status'])
    if (err[k] !== undefined && err[k] !== null) out[k] = err[k];
  if (err.stack) out.stack = String(err.stack).split('\n').slice(1, 9).join('\n');
  if (err.cause && err.cause !== err) out.cause = serializeErr(err.cause);
  return out;
}

export const logger = pino({
  level: env.isTest ? 'silent' : env.LOG_LEVEL,
  redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
  serializers: { err: serializeErr, error: serializeErr },
  base: { service: 'nine-api' },
  ...(env.NODE_ENV === 'development'
    ? { transport: { target: 'pino-pretty', options: { colorize: true } } }
    : {}),
});
