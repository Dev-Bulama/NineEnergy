import crypto from 'node:crypto';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { env } from '../config/env.js';
import { HttpError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

/**
 * Passkeys (WebAuthn): the website's fingerprint / face / Windows Hello sign-in.
 * The browser's authenticator keeps the private key; we keep the public key and a counter.
 */
const MAX_PASSKEYS = 10;
const CHALLENGE_TTL_MS = 5 * 60_000;
const b64url = (buf) => Buffer.from(buf).toString('base64url');

/**
 * The web address the request came from, when it is this site: its Origin is the very host the
 * request was sent to (so the page was served by us), or one of the configured origins. This
 * lets passkeys work on whichever domain the site is opened on (the test domain now,
 * thenineenergy.com later) without depending on APP_URL. A page on another host gets nothing.
 */
export function pageOrigin(req, corsOrigins = env.corsOrigins) {
  const raw = req.get?.('origin');
  if (!raw) return undefined;
  try {
    const o = new URL(raw);
    if (o.origin !== raw.replace(/\/$/, '')) return undefined;
    if (o.hostname === req.hostname) return o.origin;
    const listed = [env.APP_URL, ...corsOrigins].some((c) => {
      try {
        return new URL(c.trim()).origin === o.origin;
      } catch {
        return false;
      }
    });
    return listed ? o.origin : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Relying party: the site's domain. IP addresses can't hold passkeys, so local runs use localhost.
 * `page` (from pageOrigin) wins over APP_URL: the passkey must belong to the address in the bar.
 */
export function relyingParty(appUrl = env.APP_URL, corsOrigins = env.corsOrigins, page) {
  const app = new URL(page || appUrl);
  const isIp = /^[\d.]+$|^\[/.test(app.hostname);
  // The bare domain, so a passkey works on both www.example.com and example.com.
  const rpID = isIp ? 'localhost' : app.hostname.replace(/^www\./, '');
  const local = isIp ? [`${app.protocol}//localhost${app.port ? `:${app.port}` : ''}`] : [];
  const port = app.port ? `:${app.port}` : '';
  const both = isIp
    ? []
    : [`${app.protocol}//${rpID}${port}`, `${app.protocol}//www.${rpID}${port}`];
  const origins = [...new Set([app.origin, ...both, ...local, ...corsOrigins.map((o) => o.trim())])]
    .filter(Boolean)
    // Only origins on the passkey's domain can use it.
    .filter((o) => {
      try {
        const h = new URL(o).hostname;
        return h === rpID || h.endsWith(`.${rpID}`);
      } catch {
        return false;
      }
    });
  return { rpID, rpName: 'The Nine Energy', origins };
}

async function saveChallenge(db, challenge, purpose, userId = null) {
  await db('webauthn_challenges').where('expires_at', '<', new Date()).del();
  await db('webauthn_challenges').insert({
    challenge,
    purpose,
    user_id: userId,
    expires_at: new Date(Date.now() + CHALLENGE_TTL_MS),
  });
}

/** Checks a challenge exists for this purpose (and user) and uses it up: each works once. */
const consumeChallenge = (db, purpose, userId) => async (challenge) => {
  const q = db('webauthn_challenges')
    .where({ challenge: String(challenge).slice(0, 128), purpose })
    .where('expires_at', '>', new Date());
  if (userId) q.where({ user_id: userId });
  return (await q.del()) === 1;
};

const failed = () =>
  new HttpError(
    400,
    'PASSKEY_FAILED',
    'We couldn’t confirm that passkey. Please try again, or sign in with your password.',
  );

// ── Adding a passkey (signed in) ────────────────────────────────────────────

export async function registrationOptions(db, user, page) {
  const existing = await db('passkeys')
    .where({ user_id: user.id })
    .select('credential_id', 'transports');
  if (existing.length >= MAX_PASSKEYS)
    throw new HttpError(
      409,
      'PASSKEY_LIMIT',
      `You can have up to ${MAX_PASSKEYS} passkeys. Remove one first.`,
    );
  const { rpID, rpName } = relyingParty(undefined, undefined, page);
  const options = await generateRegistrationOptions({
    rpName,
    rpID,
    userName: user.email,
    userDisplayName: `${user.first_name} ${user.last_name}`.trim() || user.email,
    userID: new TextEncoder().encode(user.public_id),
    attestationType: 'none',
    excludeCredentials: existing.map((c) => ({
      id: c.credential_id,
      transports: c.transports ? c.transports.split(',') : undefined,
    })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  await saveChallenge(db, options.challenge, 'register', user.id);
  return options;
}

export async function addPasskey(db, user, { response, name }, page) {
  const { rpID, origins } = relyingParty(undefined, undefined, page);
  let result;
  try {
    result = await verifyRegistrationResponse({
      response,
      expectedChallenge: consumeChallenge(db, 'register', user.id),
      expectedOrigin: origins,
      expectedRPID: rpID,
      requireUserVerification: true,
    });
  } catch (err) {
    logger.info({ err: err.message }, 'passkey registration rejected');
    throw failed();
  }
  if (!result.verified || !result.registrationInfo) throw failed();
  const { credential, credentialBackedUp } = result.registrationInfo;
  if (await db('passkeys').where({ credential_id: credential.id }).first('id'))
    throw new HttpError(409, 'PASSKEY_EXISTS', 'This passkey is already saved.');
  const row = {
    public_id: crypto.randomUUID(),
    user_id: user.id,
    credential_id: credential.id,
    public_key: b64url(credential.publicKey),
    counter: credential.counter || 0,
    transports: (credential.transports || []).join(',').slice(0, 200) || null,
    name:
      String(name || '')
        .trim()
        .slice(0, 80) || 'Passkey',
    backed_up: Boolean(credentialBackedUp),
  };
  await db('passkeys').insert(row);
  return serialize(await db('passkeys').where({ public_id: row.public_id }).first());
}

export function serialize(p) {
  return {
    id: p.public_id,
    name: p.name,
    synced: Boolean(p.backed_up),
    createdAt: p.created_at,
    lastUsedAt: p.last_used_at,
  };
}

export async function listPasskeys(db, user) {
  const rows = await db('passkeys').where({ user_id: user.id }).orderBy('created_at', 'desc');
  return rows.map(serialize);
}

export async function removePasskey(db, user, publicId) {
  const row = await db('passkeys').where({ user_id: user.id, public_id: publicId }).first();
  if (!row) throw new HttpError(404, 'NOT_FOUND', 'That passkey wasn’t found.');
  await db('passkeys').where({ id: row.id }).del();
  return serialize(row);
}

// ── Signing in with a passkey ───────────────────────────────────────────────

export async function loginOptions(db, page) {
  const { rpID } = relyingParty(undefined, undefined, page);
  // No allow-list: the browser offers whichever of this site's passkeys the device holds.
  const options = await generateAuthenticationOptions({ rpID, userVerification: 'required' });
  await saveChallenge(db, options.challenge, 'login');
  return options;
}

/** The user the passkey belongs to, once its signature checks out. */
export async function verifyLogin(db, response, page) {
  const id = typeof response?.id === 'string' ? response.id.slice(0, 700) : '';
  const passkey = id && (await db('passkeys').where({ credential_id: id }).first());
  if (!passkey) {
    // Use the challenge up anyway, so it can't be retried.
    const challenge = clientChallenge(response);
    if (challenge) await consumeChallenge(db, 'login')(challenge);
    throw new HttpError(
      400,
      'PASSKEY_UNKNOWN',
      'This passkey isn’t linked to an account here. Sign in with your password, then add it in Security.',
    );
  }
  const { rpID, origins } = relyingParty(undefined, undefined, page);
  let result;
  try {
    result = await verifyAuthenticationResponse({
      response,
      expectedChallenge: consumeChallenge(db, 'login'),
      expectedOrigin: origins,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: {
        id: passkey.credential_id,
        publicKey: Buffer.from(passkey.public_key, 'base64url'),
        counter: Number(passkey.counter),
        transports: passkey.transports ? passkey.transports.split(',') : undefined,
      },
    });
  } catch (err) {
    logger.info({ err: err.message }, 'passkey sign-in rejected');
    throw failed();
  }
  if (!result.verified) throw failed();
  await db('passkeys')
    .where({ id: passkey.id })
    .update({
      counter: result.authenticationInfo.newCounter,
      backed_up: Boolean(result.authenticationInfo.credentialBackedUp),
      last_used_at: db.fn.now(),
    });
  return db('users').where({ id: passkey.user_id }).first();
}

function clientChallenge(response) {
  try {
    const data = JSON.parse(Buffer.from(response.response.clientDataJSON, 'base64url').toString());
    return typeof data.challenge === 'string' ? data.challenge : null;
  } catch {
    return null;
  }
}
