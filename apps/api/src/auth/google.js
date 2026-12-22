import { createRemoteJWKSet, jwtVerify } from 'jose';
import { env } from '../config/env.js';
import { HttpError } from '../lib/errors.js';

/**
 * Checks a Google Identity Services ID token ("credential"): signed by Google, issued for
 * this site's client ID, not expired. Tests point GOOGLE_CERTS_URL at their own keys;
 * production always uses Google's.
 */
const GOOGLE_CERTS = 'https://www.googleapis.com/oauth2/v3/certs';
let keys = null;
let keysUrl = null;

function keySet() {
  const url = (!env.isProd && process.env.GOOGLE_CERTS_URL) || GOOGLE_CERTS;
  if (!keys || keysUrl !== url) {
    keys = createRemoteJWKSet(new URL(url), { timeoutDuration: 8000, cooldownDuration: 30_000 });
    keysUrl = url;
  }
  return keys;
}

export async function verifyGoogleCredential(credential, clientId) {
  try {
    const { payload } = await jwtVerify(credential, keySet(), {
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
      audience: clientId,
      clockTolerance: 60,
    });
    if (!payload.sub) throw new Error('no subject');
    return payload;
  } catch (err) {
    if (err?.code === 'ERR_JWKS_TIMEOUT' || err?.code === 'ERR_JOSE_GENERIC')
      throw new HttpError(503, 'GOOGLE_UNAVAILABLE', 'Couldn’t reach Google. Please try again.');
    throw new HttpError(401, 'GOOGLE_INVALID', 'Google sign-in didn’t work. Please try again.');
  }
}
