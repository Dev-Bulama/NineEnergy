import net from 'node:net';
import crypto from 'node:crypto';
import { z } from 'zod';
import { rateLimit } from 'express-rate-limit';
import { HttpError } from '../lib/errors.js';
import { hmac, safeEqual } from '../lib/crypto.js';
import { parseJson } from '../lib/json.js';
import { getSetting } from '../services/settings.js';
import { env } from '../config/env.js';

/**
 * Reseller API keys. A key looks like `nk_<keyId>_<secret>`. Only an HMAC of the whole key
 * is stored, so it is shown once, when created. Keys carry scopes (read, purchase) and an
 * optional IP allow-list (addresses or IPv4/IPv6 CIDR ranges).
 */

export const SCOPES = ['read', 'purchase'];
export const RESELLER_TIERS = ['agent', 'reseller'];
const MAX_KEYS = 5;
const KEY_RE = /^nk_([a-z0-9]{12})_([A-Za-z0-9_-]{40})$/;

const ipEntry = z
  .string()
  .trim()
  .refine((v) => parseIpEntry(v) !== null, 'Enter an IP address or range like 102.89.0.0/16');

export const keySchema = z
  .object({
    name: z.string().trim().min(2, 'Name the key').max(60),
    scopes: z.array(z.enum(SCOPES)).min(1, 'Choose at least one permission').max(2),
    ipAllowlist: z.array(ipEntry).max(20).default([]),
  })
  .strict();

/** "1.2.3.4" | "1.2.3.0/24" | "2001:db8::/32" → {address, prefix, family} or null. */
export function parseIpEntry(v) {
  const [address, bits, extra] = String(v).split('/');
  if (extra !== undefined) return null;
  const family = net.isIPv4(address) ? 'ipv4' : net.isIPv6(address) ? 'ipv6' : null;
  if (!family) return null;
  const max = family === 'ipv4' ? 32 : 128;
  if (bits === undefined) return { address, prefix: max, family };
  if (!/^\d{1,3}$/.test(bits) || Number(bits) > max) return null;
  return { address, prefix: Number(bits), family };
}

/** Is this client IP inside the allow-list? An empty list allows any address. */
export function ipAllowed(ip, list) {
  if (!list?.length) return true;
  const clean = String(ip || '').replace(/^::ffff:/, '');
  const family = net.isIPv4(clean) ? 'ipv4' : net.isIPv6(clean) ? 'ipv6' : null;
  if (!family) return false;
  const bl = new net.BlockList();
  for (const e of list.map(parseIpEntry).filter(Boolean)) {
    if (e.prefix === (e.family === 'ipv4' ? 32 : 128)) bl.addAddress(e.address, e.family);
    else bl.addSubnet(e.address, e.prefix, e.family);
  }
  return bl.check(clean, family);
}

const serializeKey = (k) => ({
  id: Number(k.id),
  name: k.name,
  prefix: `nk_${k.key_id}_`,
  last4: k.last4,
  scopes: parseJson(k.scopes, []),
  ipAllowlist: parseJson(k.ip_allowlist, []),
  lastUsedAt: k.last_used_at,
  lastUsedIp: k.last_used_ip,
  revokedAt: k.revoked_at,
  createdAt: k.created_at,
});

async function ensureReseller(db, user) {
  const cfg = await getSetting(db, 'resellerApi');
  if (!cfg.enabled)
    throw new HttpError(403, 'API_DISABLED', 'The reseller API is switched off right now.');
  if (!RESELLER_TIERS.includes(user.tier))
    throw new HttpError(
      403,
      'RESELLER_ONLY',
      'API access is for agents and resellers. Ask to upgrade your account first.',
    );
}

export async function listKeys(db, userId) {
  const rows = await db('api_keys').where({ user_id: userId }).orderBy('id', 'desc');
  return rows.map(serializeKey);
}

export async function createKey(db, user, input) {
  await ensureReseller(db, user);
  const data = keySchema.parse(input);
  const [{ n }] = await db('api_keys')
    .where({ user_id: user.id })
    .whereNull('revoked_at')
    .count({ n: '*' });
  if (Number(n) >= MAX_KEYS)
    throw new HttpError(409, 'TOO_MANY_KEYS', `You can have up to ${MAX_KEYS} active keys.`);
  const keyIdFull = crypto.randomBytes(6).toString('hex');
  const secret = crypto.randomBytes(30).toString('base64url');
  const key = `nk_${keyIdFull}_${secret}`;
  const [id] = await db('api_keys').insert({
    user_id: user.id,
    name: data.name,
    key_id: keyIdFull,
    secret_hash: hmac(key),
    last4: secret.slice(-4),
    scopes: JSON.stringify([...new Set(data.scopes)]),
    ip_allowlist: JSON.stringify(data.ipAllowlist),
  });
  const row = await db('api_keys').where({ id }).first();
  return { key: serializeKey(row), secret: key };
}

/** Revoke a key. `userId` limits it to the owner; staff pass null. */
export async function revokeKey(db, id, { userId = null, actorId }) {
  const q = db('api_keys').where({ id: Number(id) || 0 });
  if (userId) q.where({ user_id: userId });
  const k = await q.first();
  if (!k) throw new HttpError(404, 'NOT_FOUND', 'Key not found.');
  if (!k.revoked_at)
    await db('api_keys')
      .where({ id: k.id })
      .update({ revoked_at: new Date(), revoked_by: actorId });
  return serializeKey(await db('api_keys').where({ id: k.id }).first());
}

const unauthorized = (msg = 'Send a valid API key in the X-API-Key header.') =>
  new HttpError(401, 'INVALID_API_KEY', msg);

/**
 * Authenticate a reseller API request from the X-API-Key header and check the scope,
 * the IP allow-list, the account and the feature switch. Sets req.user and req.apiKey.
 */
export function apiKeyAuth({ db }) {
  return async (req, _res, next) => {
    try {
      const m = KEY_RE.exec(req.get('x-api-key') || '');
      if (!m) throw unauthorized();
      const k = await db('api_keys').where({ key_id: m[1] }).first();
      if (!k || !safeEqual(k.secret_hash, hmac(m[0]))) throw unauthorized();
      if (k.revoked_at) throw unauthorized('This API key has been revoked.');
      const user = await db('users').where({ id: k.user_id }).first();
      if (!user || user.status !== 'active')
        throw new HttpError(403, 'ACCOUNT_INACTIVE', 'This account can’t use the API.');
      await ensureReseller(db, user);
      if (!ipAllowed(req.ip, parseJson(k.ip_allowlist, [])))
        throw new HttpError(
          403,
          'IP_NOT_ALLOWED',
          `Requests from ${req.ip} aren’t allowed for this key.`,
        );
      req.user = user;
      req.apiKey = { id: Number(k.id), scopes: parseJson(k.scopes, []) };
      // Last-use is informational: a slow write never delays the request.
      if (
        !k.last_used_at ||
        Date.now() - new Date(k.last_used_at).getTime() > 60_000 ||
        k.last_used_ip !== req.ip
      )
        db('api_keys')
          .where({ id: k.id })
          .update({ last_used_at: new Date(), last_used_ip: req.ip })
          .catch(() => {});
      next();
    } catch (e) {
      next(e);
    }
  };
}

export const requireScope = (scope) => (req, _res, next) =>
  next(
    req.apiKey?.scopes.includes(scope)
      ? undefined
      : new HttpError(403, 'SCOPE_REQUIRED', `This key doesn’t have the “${scope}” permission.`),
  );

/** Per-key rate limit (requests per minute from Admin › Settings). */
export function keyRateLimit({ db }) {
  return rateLimit({
    windowMs: 60_000,
    limit: async () => (await getSetting(db, 'resellerApi')).requestsPerMinute,
    keyGenerator: (req) => `key:${req.apiKey.id}`,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: () => env.isTest && process.env.RESELLER_RATE_LIMIT !== 'on',
    message: {
      error: { code: 'RATE_LIMITED', message: 'Too many requests for this key. Slow down.' },
    },
  });
}
