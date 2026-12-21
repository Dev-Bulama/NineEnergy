import { getIntegrationCached } from '../integrations/store.js';

/** Turnstile config from Admin › Integrations (falls back to TURNSTILE_* env vars). */
export async function captchaConfig(db) {
  const c = await getIntegrationCached(db, 'captcha');
  const enabled = Boolean(c.enabled && c.secrets.secretKey && c.public.siteKey);
  return { enabled, siteKey: enabled ? c.public.siteKey : null, secretKey: c.secrets.secretKey };
}

export const captchaEnabled = async (db) => (await captchaConfig(db)).enabled;

/** Verify a Cloudflare Turnstile token. `fetchImpl` is injectable for tests. */
export async function verifyCaptcha(db, token, ip, { fetchImpl = fetch } = {}) {
  const cfg = await captchaConfig(db);
  if (!cfg.enabled) return true;
  if (!token) return false;
  try {
    const res = await fetchImpl('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret: cfg.secretKey, response: token, remoteip: ip || '' }),
      signal: AbortSignal.timeout(10_000),
    });
    const data = await res.json();
    return Boolean(data.success);
  } catch {
    return false;
  }
}
