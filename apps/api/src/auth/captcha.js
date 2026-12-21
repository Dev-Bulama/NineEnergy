import { env } from '../config/env.js';

export const captchaEnabled = () => Boolean(env.TURNSTILE_SECRET_KEY && env.TURNSTILE_SITE_KEY);

/** Verify a Cloudflare Turnstile token. `fetchImpl` is injectable for tests. */
export async function verifyCaptcha(token, ip, { fetchImpl = fetch } = {}) {
  if (!captchaEnabled()) return true;
  if (!token) return false;
  try {
    const res = await fetchImpl('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        secret: env.TURNSTILE_SECRET_KEY,
        response: token,
        remoteip: ip || '',
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const data = await res.json();
    return Boolean(data.success);
  } catch {
    return false;
  }
}
