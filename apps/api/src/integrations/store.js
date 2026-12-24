import { encrypt, decrypt, maskSecret } from '../lib/crypto.js';
import { parseJson } from '../lib/json.js';
import { env } from '../config/env.js';

/** Secret field names per provider (encrypted at rest, masked when shown). */
export const INTEGRATIONS = {
  paystack: { secrets: ['secretKey'], public: ['publicKey'] },
  vtpass: { secrets: ['apiKey', 'publicKey', 'secretKey'], public: ['preset', 'baseUrl'] },
  // Identity verification (BVN/NIN). provider: dojah. appId is not secret.
  kyc: { secrets: ['secretKey'], public: ['provider', 'appId', 'baseUrl'] },
  // Alternative gateways: keys stored and tested now; checkout support comes later.
  flutterwave: { secrets: ['secretKey'], public: ['publicKey'] },
  monnify: { secrets: ['apiKey', 'secretKey'], public: ['contractCode', 'baseUrl'] },
  termii: { secrets: ['apiKey'], public: ['senderId', 'baseUrl'] },
  smtp: { secrets: ['password'], public: ['host', 'port', 'user', 'from'] },
  // iOS push straight to APNs (token auth, .p8 key).
  apns: { secrets: ['privateKey'], public: ['keyId', 'teamId', 'bundleId'] },
  // Android push through Firebase Cloud Messaging: the service-account JSON file.
  fcm: { secrets: ['serviceAccount'], public: [] },
  captcha: { secrets: ['secretKey'], public: ['provider', 'siteKey'] },
};

/** Env fallbacks so local dev/tests work before an admin saves keys. */
function envConfig(provider) {
  if (provider === 'paystack' && env.PAYSTACK_SECRET_KEY) {
    return {
      enabled: true,
      mode: env.PAYSTACK_SECRET_KEY.startsWith('sk_live_') ? 'live' : 'test',
      secrets: { secretKey: env.PAYSTACK_SECRET_KEY },
      public: { publicKey: env.PAYSTACK_PUBLIC_KEY },
    };
  }
  if (provider === 'vtpass' && env.VTPASS_API_KEY) {
    return {
      enabled: true,
      mode: env.VTPASS_ENV === 'live' ? 'live' : 'test',
      secrets: {
        apiKey: env.VTPASS_API_KEY,
        publicKey: env.VTPASS_PUBLIC_KEY,
        secretKey: env.VTPASS_SECRET_KEY,
      },
      public: env.VTPASS_BASE_URL
        ? { preset: 'custom', baseUrl: env.VTPASS_BASE_URL }
        : { preset: env.VTPASS_ENV },
    };
  }
  if (provider === 'termii' && env.TERMII_API_KEY) {
    return {
      enabled: true,
      mode: 'live',
      secrets: { apiKey: env.TERMII_API_KEY },
      public: { senderId: env.TERMII_SENDER_ID, baseUrl: env.TERMII_BASE_URL },
    };
  }
  if (provider === 'smtp' && env.SMTP_HOST) {
    return {
      enabled: true,
      mode: 'live',
      secrets: { password: env.SMTP_PASSWORD || '' },
      public: {
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        user: env.SMTP_USER || '',
        from: env.SMTP_FROM,
      },
    };
  }
  if (provider === 'captcha' && env.TURNSTILE_SECRET_KEY && env.TURNSTILE_SITE_KEY) {
    return {
      enabled: true,
      mode: 'live',
      secrets: { secretKey: env.TURNSTILE_SECRET_KEY },
      public: { provider: 'turnstile', siteKey: env.TURNSTILE_SITE_KEY },
    };
  }
  return null;
}

/** Full config for server-side use (decrypted). DB values win over env. */
export async function getIntegration(db, provider) {
  const row = await db('integrations').where({ provider }).first();
  if (row?.secret_config) {
    return {
      enabled: Boolean(row.is_enabled),
      mode: row.mode,
      secrets: JSON.parse(decrypt(row.secret_config)),
      public: parseJson(row.public_config, {}),
    };
  }
  return envConfig(provider) || { enabled: false, mode: 'test', secrets: {}, public: {} };
}

/** Safe view for the admin UI: secrets masked, never returned in full. */
export async function describeIntegration(db, provider) {
  const cfg = await getIntegration(db, provider);
  const masked = Object.fromEntries(
    Object.entries(cfg.secrets).map(([k, v]) => [k, v ? maskSecret(v) : null]),
  );
  const row = await db('integrations').where({ provider }).first('updated_at');
  return {
    provider,
    enabled: cfg.enabled,
    mode: cfg.mode,
    secrets: masked,
    public: cfg.public,
    source: row ? 'admin' : cfg.enabled ? 'env' : 'none',
  };
}

/** Save config; blank secret fields keep their current value. */
export async function saveIntegration(
  db,
  provider,
  { enabled, mode, secrets = {}, public: pub = {} },
  userId,
) {
  const current = await getIntegration(db, provider);
  const merged = { ...current.secrets };
  for (const k of INTEGRATIONS[provider].secrets) if (secrets[k]) merged[k] = secrets[k];
  await db('integrations')
    .insert({
      provider,
      is_enabled: enabled,
      mode,
      secret_config: encrypt(JSON.stringify(merged)),
      public_config: JSON.stringify(pub),
      updated_by: userId,
    })
    .onConflict('provider')
    .merge(['is_enabled', 'mode', 'secret_config', 'public_config', 'updated_by']);
  integrationCache.clear();
}

// Short cache for hot paths (every email, SMS and sign-in reads its provider's config).
const integrationCache = new Map();
export async function getIntegrationCached(db, provider, ttlMs = env.isTest ? 0 : 30_000) {
  const hit = integrationCache.get(provider);
  if (hit && hit.exp > Date.now()) return hit.value;
  const value = await getIntegration(db, provider);
  if (ttlMs) integrationCache.set(provider, { value, exp: Date.now() + ttlMs });
  return value;
}
