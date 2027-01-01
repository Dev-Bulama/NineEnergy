import crypto from 'node:crypto';
import { HttpError } from '../lib/errors.js';
import { audit } from '../auth/audit.js';
import {
  INTEGRATIONS,
  getIntegration,
  describeIntegration,
  saveIntegration,
} from '../integrations/store.js';
import { smtpTransport } from '../messaging/index.js';
import { resendWaitingEmails, waitingEmails } from '../auth/emailResends.js';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { fcmAccessToken, parseServiceAccount, resetFcmTokenCache } from '../messaging/push.js';

/**
 * Admin › Integrations. Keys are encrypted at rest (AES-256-GCM) and only ever returned
 * masked. Paystack and VTpass keep their own screens (they have extra settings); every
 * provider can be tested from here. Tests make one harmless call (a balance or sign-in
 * check) and never send a message or move money.
 */

const field = (key, label, extra = {}) => ({ key, label, ...extra });

export const PROVIDERS = {
  paystack: {
    label: 'Paystack',
    category: 'payments',
    description: 'Card checkout and bank-transfer funding.',
    // Saved through PUT /admin/integrations/paystack (adminWallet.js), which checks key formats.
    fields: [
      field('secretKey', 'Secret key', { secret: true, placeholder: 'sk_test_…' }),
      field('publicKey', 'Public key', { placeholder: 'pk_test_…' }),
    ],
  },
  vtpass: {
    label: 'VTpass',
    category: 'services',
    description: 'Airtime, data, electricity, TV and exam PINs.',
    // Saved through PUT /admin/integrations/vtpass (adminVtpass.js), which checks the preset.
    fields: [
      field('preset', 'Environment', {
        options: [
          { value: 'sandbox', label: 'Sandbox (testing)' },
          { value: 'live', label: 'Live: vtpass.com' },
          { value: 'live_api_service', label: 'Live: api-service.vtpass.com' },
          { value: 'custom', label: 'Custom URL' },
        ],
        default: 'sandbox',
        hint: 'Use Live with your live keys. Sandbox keys only work with Sandbox.',
      }),
      field('baseUrl', 'Custom base URL', {
        placeholder: 'https://…/api/',
        showIf: { preset: 'custom' },
      }),
      field('apiKey', 'API key', { secret: true }),
      field('publicKey', 'Public key', { secret: true, placeholder: 'PK_…' }),
      field('secretKey', 'Secret key', { secret: true, placeholder: 'SK_…' }),
    ],
    settingsAt: '/admin/vtpass/settings',
  },
  flutterwave: {
    label: 'Flutterwave',
    category: 'payments',
    description: 'Backup payment gateway. Keys are stored now; checkout comes later.',
    fields: [
      field('secretKey', 'Secret key', { secret: true, placeholder: 'FLWSECK_TEST-…' }),
      field('publicKey', 'Public key', { placeholder: 'FLWPUBK_TEST-…' }),
    ],
  },
  monnify: {
    label: 'Monnify',
    category: 'payments',
    description: 'Backup bank-transfer accounts. Keys are stored now; funding comes later.',
    fields: [
      field('apiKey', 'API key', { secret: true }),
      field('secretKey', 'Secret key', { secret: true }),
      field('contractCode', 'Contract code'),
      field('baseUrl', 'API base URL', { placeholder: 'https://sandbox.monnify.com' }),
    ],
  },
  termii: {
    label: 'Termii (SMS)',
    category: 'messaging',
    description: 'Verification codes, tokens and alerts by SMS.',
    fields: [
      field('apiKey', 'API key', { secret: true }),
      field('senderId', 'Sender ID', { placeholder: 'NineEnergy' }),
      field('baseUrl', 'API base URL', { placeholder: 'https://api.ng.termii.com' }),
    ],
  },
  smtp: {
    label: 'Email (SMTP)',
    category: 'messaging',
    description: 'Receipts, verification codes and notices by email.',
    fields: [
      field('host', 'Host', { placeholder: 'smtp.hostinger.com' }),
      field('port', 'Port', { placeholder: '465' }),
      field('user', 'Username'),
      field('password', 'Password', { secret: true }),
      field('from', 'From address', { placeholder: 'The Nine Energy <no-reply@…>' }),
    ],
  },
  apns: {
    label: 'Apple push (APNs)',
    category: 'messaging',
    description: 'Push notifications to the iOS app, sent straight to Apple.',
    fields: [
      field('keyId', 'Key ID', { placeholder: 'ABC123DEFG' }),
      field('teamId', 'Team ID'),
      field('bundleId', 'Bundle ID', { placeholder: 'com.thenineenergy.app' }),
      field('privateKey', 'Private key (.p8 contents)', { secret: true, multiline: true }),
    ],
  },
  fcm: {
    label: 'Android push (Firebase)',
    category: 'messaging',
    description:
      'Push notifications to the Android app. Firebase only delivers them; nothing is stored there.',
    fields: [
      field('serviceAccount', 'Service-account JSON file', {
        secret: true,
        multiline: true,
        placeholder: '{ "type": "service_account", "project_id": … }',
      }),
    ],
  },
  captcha: {
    label: 'Captcha (Cloudflare Turnstile)',
    category: 'security',
    description: 'Bot check on sign-up and after repeated failed sign-ins.',
    fields: [field('siteKey', 'Site key'), field('secretKey', 'Secret key', { secret: true })],
  },
};

export async function listIntegrations(db) {
  const rows = await db('integrations as i')
    .leftJoin('users as u', 'u.id', 'i.updated_by')
    .select('i.provider', 'i.updated_at', 'u.first_name', 'u.last_name');
  const meta = Object.fromEntries(rows.map((r) => [r.provider, r]));
  const items = [];
  for (const [key, p] of Object.entries(PROVIDERS)) {
    const d = await describeIntegration(db, key);
    const m = meta[key];
    items.push({
      provider: key,
      label: p.label,
      category: p.category,
      description: p.description,
      settingsAt: p.settingsAt || null,
      fields: p.fields || null,
      enabled: d.enabled,
      mode: d.mode,
      secrets: d.secrets,
      public: d.public,
      source: d.source,
      updatedAt: m?.updated_at || null,
      updatedBy: m ? `${m.first_name} ${m.last_name}` : null,
    });
  }
  return { items };
}

function assertGeneric(provider) {
  if (!PROVIDERS[provider]?.fields || provider === 'paystack')
    throw new HttpError(404, 'NOT_FOUND', 'Manage this integration on its own page.');
}

export async function updateIntegration(db, req, provider, input) {
  assertGeneric(provider);
  const def = INTEGRATIONS[provider];
  const secrets = Object.fromEntries(
    def.secrets.map((k) => [k, String(input.secrets?.[k] || '').trim()]),
  );
  const pub = Object.fromEntries(
    def.public.map((k) => [k, String(input.public?.[k] ?? '').trim()]),
  );
  if (provider === 'fcm' && secrets.serviceAccount) {
    try {
      parseServiceAccount(secrets.serviceAccount);
    } catch (err) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'That isn’t a valid service-account file.', {
        fields: {
          serviceAccount: err.message.startsWith('error:')
            ? 'The private key in the file is damaged'
            : err.message,
        },
      });
    }
  }
  if (provider === 'apns' && secrets.privateKey) {
    try {
      crypto.createPrivateKey(secrets.privateKey);
    } catch {
      throw new HttpError(422, 'VALIDATION_ERROR', 'That isn’t a valid .p8 key.', {
        fields: { privateKey: 'Paste the whole .p8 file, including the BEGIN/END lines' },
      });
    }
  }
  const before = await describeIntegration(db, provider);
  await saveIntegration(
    db,
    provider,
    { enabled: Boolean(input.enabled), mode: input.mode || 'live', secrets, public: pub },
    req.user.id,
  );
  const after = await describeIntegration(db, provider);
  // Only masked values reach the audit log.
  await audit(db, req, {
    action: 'integration.update',
    entityType: 'integration',
    entityId: provider,
    before,
    after: { ...after, changedSecrets: Object.keys(secrets).filter((k) => secrets[k]) },
  });
  if (provider === 'smtp') sendWaitingEmails(db);
  return after;
}

/** Customers waiting for a code email get it now, in the background. */
function sendWaitingEmails(db) {
  resendWaitingEmails(db).catch((err) =>
    logger.warn({ err: err.message }, 'sending waiting emails failed'),
  );
}

const json = async (res) => {
  try {
    return await res.json();
  } catch {
    return {};
  }
};
const timeout = () => AbortSignal.timeout(10_000);

/** One harmless call per provider. Returns { ok, message }. */
const CHECKS = {
  async paystack(cfg, fetchImpl) {
    const res = await fetchImpl(`${env.PAYSTACK_BASE_URL || 'https://api.paystack.co'}/balance`, {
      headers: { Authorization: `Bearer ${cfg.secrets.secretKey}` },
      signal: timeout(),
    });
    return res.ok
      ? { ok: true, message: 'Paystack accepted the key.' }
      : { ok: false, message: `Paystack returned ${res.status}.` };
  },
  async flutterwave(cfg, fetchImpl) {
    const res = await fetchImpl('https://api.flutterwave.com/v3/balances/NGN', {
      headers: { Authorization: `Bearer ${cfg.secrets.secretKey}` },
      signal: timeout(),
    });
    return res.ok
      ? { ok: true, message: 'Flutterwave accepted the key.' }
      : { ok: false, message: `Flutterwave returned ${res.status}.` };
  },
  async monnify(cfg, fetchImpl) {
    const base = cfg.public.baseUrl || 'https://sandbox.monnify.com';
    const basic = Buffer.from(`${cfg.secrets.apiKey}:${cfg.secrets.secretKey}`).toString('base64');
    const res = await fetchImpl(`${base}/api/v1/auth/login`, {
      method: 'POST',
      headers: { Authorization: `Basic ${basic}` },
      signal: timeout(),
    });
    const body = await json(res);
    return res.ok && body.requestSuccessful
      ? { ok: true, message: 'Monnify signed in with these keys.' }
      : { ok: false, message: body.responseMessage || `Monnify returned ${res.status}.` };
  },
  async termii(cfg, fetchImpl) {
    const base = cfg.public.baseUrl || 'https://api.ng.termii.com';
    const res = await fetchImpl(
      `${base}/api/get-balance?api_key=${encodeURIComponent(cfg.secrets.apiKey || '')}`,
      { signal: timeout() },
    );
    const body = await json(res);
    return res.ok && body.balance != null
      ? { ok: true, message: `Termii balance: ${body.currency || ''} ${body.balance}`.trim() }
      : { ok: false, message: body.message || `Termii returned ${res.status}.` };
  },
  async smtp(cfg) {
    const t = smtpTransport({
      host: cfg.public.host,
      port: Number(cfg.public.port) || 587,
      user: cfg.public.user,
      pass: cfg.secrets.password,
    });
    try {
      await t.verify();
      return { ok: true, message: 'Connected and signed in to the mail server.' };
    } finally {
      t.close();
    }
  },
  async apns(cfg) {
    // Token auth needs no network: if we can sign a provider token, Apple will accept it
    // as long as the key ID and team ID match the key.
    const { keyId, teamId, bundleId } = cfg.public;
    if (!keyId || !teamId || !bundleId)
      return { ok: false, message: 'Fill in the key ID, team ID and bundle ID.' };
    const key = crypto.createPrivateKey(cfg.secrets.privateKey || '');
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const unsigned = `${b64({ alg: 'ES256', kid: keyId })}.${b64({ iss: teamId, iat: Math.floor(Date.now() / 1000) })}`;
    crypto.sign('sha256', Buffer.from(unsigned), { key, dsaEncoding: 'ieee-p1363' });
    return { ok: true, message: 'The key signs push tokens correctly.' };
  },
  async fcm(cfg, fetchImpl) {
    // Signs in to Google with the service account; sends nothing to any phone.
    const sa = parseServiceAccount(cfg.secrets.serviceAccount || '');
    resetFcmTokenCache();
    await fcmAccessToken(sa, fetchImpl);
    return { ok: true, message: `Google accepted the key for project ${sa.project_id}.` };
  },
  async captcha(cfg, fetchImpl) {
    const res = await fetchImpl('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        secret: cfg.secrets.secretKey || '',
        response: 'connection-test',
      }),
      signal: timeout(),
    });
    const codes = (await json(res))['error-codes'] || [];
    // A good secret with a dummy token fails only on the token.
    return codes.includes('invalid-input-secret')
      ? { ok: false, message: 'Cloudflare rejected the secret key.' }
      : { ok: true, message: 'Cloudflare accepted the secret key.' };
  },
};

export async function testIntegration(db, req, provider, { fetchImpl = fetch } = {}) {
  if (!PROVIDERS[provider]) throw new HttpError(404, 'NOT_FOUND', 'Unknown integration.');
  if (!CHECKS[provider])
    throw new HttpError(404, 'NOT_FOUND', 'Test this integration on its own page.');
  const cfg = await getIntegration(db, provider);
  const started = Date.now();
  let result;
  try {
    result = await CHECKS[provider](cfg, fetchImpl);
  } catch (err) {
    result = {
      ok: false,
      message:
        err.name === 'TimeoutError' || err.name === 'AbortError'
          ? 'The provider didn’t respond in time.'
          : `Couldn’t connect: ${String(err.code || err.message).slice(0, 120)}`,
    };
  }
  result.latencyMs = Date.now() - started;
  if (provider === 'smtp' && result.ok) {
    const waiting = await waitingEmails(db);
    if (waiting) {
      result.message += ` Sending ${waiting} waiting email${waiting === 1 ? '' : 's'} (codes customers asked for before email was set up).`;
      sendWaitingEmails(db);
    }
  }
  await audit(db, req, {
    action: 'integration.test',
    entityType: 'integration',
    entityId: provider,
    after: { ok: result.ok },
  });
  return result;
}
