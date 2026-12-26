import { HttpError } from '../lib/errors.js';
import { encrypt, hmac } from '../lib/crypto.js';
import { logger } from '../lib/logger.js';
import { env } from '../config/env.js';
import { getIntegration } from '../integrations/store.js';
import { getSetting } from '../services/settings.js';
import { saveUpload } from '../lib/uploads.js';
import { notifyLater } from '../notifications/index.js';
import { notifyStaff } from '../admin/workQueue.js';

/**
 * KYC tiers. Tier 1: verified email + phone (on sign-up). Tier 2: BVN or NIN checked with an
 * identity provider (Dojah; a sandbox directory stands in outside production). Tier 3: address
 * and a photo ID, reviewed by staff. ID numbers are encrypted at rest; only the last 4 digits
 * are ever shown, and an HMAC stops one ID verifying two accounts.
 */

/** Sandbox identities (non-production only). */
export const SANDBOX_IDS = {
  22222222222: {
    firstName: 'ADA',
    middleName: 'CHIOMA',
    lastName: 'OKAFOR',
    dateOfBirth: '1990-01-01',
  },
  22222222223: { firstName: 'JOHN', middleName: '', lastName: 'DOE', dateOfBirth: '1985-05-05' },
};

const DOJAH_BASE = { live: 'https://api.dojah.io', test: 'https://sandbox.dojah.io' };

export async function identityProvider(db, { fetchImpl = fetch } = {}) {
  const cfg = await getIntegration(db, 'kyc');
  if (cfg.enabled && cfg.public?.provider === 'dojah' && cfg.secrets?.secretKey) {
    const base = cfg.public.baseUrl || DOJAH_BASE[cfg.mode === 'live' ? 'live' : 'test'];
    return {
      name: 'dojah',
      async lookup(idType, number) {
        const url = `${base}/api/v1/kyc/${idType}?${idType}=${encodeURIComponent(number)}`;
        let res;
        try {
          res = await fetchImpl(url, {
            headers: { AppId: cfg.public.appId || '', Authorization: cfg.secrets.secretKey },
            signal: AbortSignal.timeout(20_000),
          });
        } catch {
          throw new HttpError(
            503,
            'KYC_UNAVAILABLE',
            'We couldn’t reach the verification service. Try again shortly.',
          );
        }
        if (res.status === 404 || res.status === 400) return null;
        if (!res.ok) {
          logger.error({ status: res.status }, 'kyc provider error');
          throw new HttpError(
            503,
            'KYC_UNAVAILABLE',
            'We couldn’t reach the verification service. Try again shortly.',
          );
        }
        const e = (await res.json())?.entity;
        if (!e) return null;
        return {
          firstName: e.first_name || e.firstname || '',
          middleName: e.middle_name || e.middlename || '',
          lastName: e.last_name || e.surname || e.lastname || '',
          dateOfBirth: e.date_of_birth || e.birthdate || null,
          reference: e.reference || null,
        };
      },
    };
  }
  if (!env.isProd)
    return { name: 'sandbox', lookup: async (_t, number) => SANDBOX_IDS[number] || null };
  throw new HttpError(503, 'KYC_UNAVAILABLE', 'Identity verification isn’t available right now.');
}

const norm = (s) =>
  String(s || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z]/g, '');

/** Both the account's first and last names must appear among the ID's names. */
export function namesMatch(user, id) {
  const idNames = [id.firstName, id.middleName, id.lastName].map(norm).filter(Boolean);
  return idNames.includes(norm(user.first_name)) && idNames.includes(norm(user.last_name));
}

function toIsoDate(v) {
  if (!v) return null;
  const d = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(0, 10);
  const m = d.match(/^(\d{1,2})[-/](\d{1,2}|[A-Za-z]{3})[-/](\d{4})$/);
  if (!m) return null;
  const months = 'JANFEBMARAPRMAYJUNJULAUGSEPOCTNOVDEC';
  const mm = /\d/.test(m[2]) ? Number(m[2]) : months.indexOf(m[2].toUpperCase()) / 3 + 1;
  return `${m[3]}-${String(mm).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

const MAX_ATTEMPTS_PER_DAY = 5;

export async function verifyTier2(db, user, { idType, idNumber, dateOfBirth }) {
  if (Number(user.kyc_tier) >= 2)
    throw new HttpError(409, 'ALREADY_VERIFIED', 'Your identity is already verified.');
  const since = new Date(Date.now() - 86_400_000);
  const [{ n }] = await db('kyc_submissions')
    .where({ user_id: user.id, tier: 2 })
    .where('created_at', '>=', since)
    .count({ n: '*' });
  if (Number(n) >= MAX_ATTEMPTS_PER_DAY)
    throw new HttpError(
      429,
      'TOO_MANY_ATTEMPTS',
      'Too many attempts today. Try again tomorrow or contact support.',
    );

  const idHash = hmac(`${idType}:${idNumber}`);
  const taken = await db('kyc_submissions')
    .where({ id_hash: idHash, status: 'verified' })
    .whereNot('user_id', user.id)
    .first('id');
  const provider = await identityProvider(db);
  const base = {
    user_id: user.id,
    tier: 2,
    id_type: idType,
    id_number_enc: encrypt(idNumber),
    id_last4: idNumber.slice(-4),
    id_hash: idHash,
    provider: provider.name,
    date_of_birth: dateOfBirth,
  };
  const fail = async (message) => {
    await db('kyc_submissions').insert({ ...base, status: 'failed', message });
    throw new HttpError(422, 'KYC_FAILED', message, { fields: { idNumber: message } });
  };
  if (taken)
    return fail('This ID is already linked to another account. Contact support if this is you.');
  const id = await provider.lookup(idType, idNumber);
  if (!id)
    return fail(`We couldn’t find that ${idType.toUpperCase()}. Check the number and try again.`);
  if (!namesMatch(user, id))
    return fail(`The name on this ${idType.toUpperCase()} doesn’t match your account name.`);
  const idDob = toIsoDate(id.dateOfBirth);
  if (idDob && dateOfBirth && idDob !== dateOfBirth)
    return fail(`The date of birth doesn’t match this ${idType.toUpperCase()}.`);

  await db.transaction(async (trx) => {
    await trx('kyc_submissions').insert({
      ...base,
      status: 'verified',
      provider_reference: id.reference || null,
      matched_name: [id.firstName, id.middleName, id.lastName]
        .filter(Boolean)
        .join(' ')
        .slice(0, 160),
      message: 'Verified',
    });
    await trx('users').where({ id: user.id }).where('kyc_tier', '<', 2).update({ kyc_tier: 2 });
    await trx('user_profiles')
      .insert({ user_id: user.id, date_of_birth: dateOfBirth || idDob })
      .onConflict('user_id')
      .merge(['date_of_birth']);
  });
  const tiers = await getSetting(db, 'kyc.tiers');
  notifyLater(
    db,
    user.id,
    {
      category: 'support',
      type: 'kyc_result',
      title: 'Identity verified: Tier 2',
      body: `Your ${idType.toUpperCase()} is verified. Your daily limit is now ${formatKobo(tiers[2]?.dailyLimit)}.`,
      link: '/app/settings/verification',
    },
    { email: true },
  );
  return { tier: 2 };
}

const formatKobo = (k) =>
  k == null ? 'unlimited' : `₦${(k / 100).toLocaleString('en-NG', { maximumFractionDigits: 0 })}`;

export async function submitTier3(db, user, { address, city, state, idType, document }) {
  if (Number(user.kyc_tier) < 2)
    throw new HttpError(409, 'TIER_REQUIRED', 'Verify your BVN or NIN (Tier 2) first.');
  if (Number(user.kyc_tier) >= 3)
    throw new HttpError(409, 'ALREADY_VERIFIED', 'You’re already on Tier 3.');
  const pending = await db('kyc_submissions')
    .where({ user_id: user.id, tier: 3, status: 'pending' })
    .first('id');
  if (pending)
    throw new HttpError(409, 'KYC_PENDING', 'Your documents are already being reviewed.');
  const file = await saveUpload(db, {
    ownerId: user.id,
    purpose: 'kyc',
    fileName: document?.fileName,
    contentBase64: document?.contentBase64,
    field: 'document',
  });
  const [id] = await db('kyc_submissions').insert({
    user_id: user.id,
    tier: 3,
    id_type: idType,
    provider: 'manual',
    status: 'pending',
    address,
    city,
    state,
    documents: JSON.stringify([
      {
        id: file.public_id,
        kind: idType,
        name: file.original_name,
        mime: file.mime,
        size: file.size,
      },
    ]),
    message: 'Under review',
  });
  await db('user_profiles')
    .insert({ user_id: user.id, address, city, state })
    .onConflict('user_id')
    .merge(['address', 'city', 'state']);
  notifyStaff(db, 'kyc.review', {
    type: 'staff.kyc_pending',
    title: 'Tier 3 documents to review',
    body: `${user.first_name} ${user.last_name} sent ${String(idType).replace(/_/g, ' ')} for review.`,
    link: '/admin/users/kyc',
  });
  return { id, status: 'pending' };
}

/** Staff decision on a Tier 3 submission. */
export async function decideKyc(db, id, { approve, note }, actor) {
  const sub = await db.transaction(async (trx) => {
    const s = await trx('kyc_submissions').where({ id }).forUpdate().first();
    if (!s) throw new HttpError(404, 'NOT_FOUND', 'Submission not found.');
    if (s.status !== 'pending')
      throw new HttpError(409, 'ALREADY_DECIDED', `This submission was already ${s.status}.`);
    if (Number(s.user_id) === Number(actor.id))
      throw new HttpError(403, 'MAKER_CHECKER', 'You can’t review your own documents.');
    await trx('kyc_submissions')
      .where({ id })
      .update({
        status: approve ? 'verified' : 'rejected',
        message: approve ? 'Verified' : note || 'Rejected',
        reviewed_by: actor.id,
        review_note: note || null,
        reviewed_at: new Date(),
      });
    if (approve)
      await trx('users')
        .where({ id: s.user_id })
        .where('kyc_tier', '<', s.tier)
        .update({ kyc_tier: s.tier });
    return s;
  });
  notifyLater(
    db,
    sub.user_id,
    {
      category: 'support',
      type: 'kyc_result',
      title: approve ? 'Tier 3 approved' : 'Tier 3 not approved',
      body: approve
        ? 'Your address and ID are verified. You now have the highest limits.'
        : `We couldn’t approve your documents${note ? `: ${note}` : ''}. You can upload new ones.`,
      link: '/app/settings/verification',
    },
    { email: true },
  );
  return { status: approve ? 'verified' : 'rejected' };
}

export async function kycStatus(db, user) {
  const tiers = await getSetting(db, 'kyc.tiers');
  const subs = await db('kyc_submissions')
    .where({ user_id: user.id })
    .orderBy('id', 'desc')
    .limit(20)
    .select('id', 'tier', 'id_type', 'id_last4', 'status', 'message', 'created_at', 'reviewed_at');
  const latest = (tier) => subs.find((s) => s.tier === tier) || null;
  const view = (s) =>
    s && {
      id: Number(s.id),
      idType: s.id_type,
      last4: s.id_last4,
      status: s.status,
      message: s.message,
      createdAt: s.created_at,
    };
  return {
    tier: Number(user.kyc_tier || 1),
    tiers: Object.entries(tiers).map(([n, t]) => ({ tier: Number(n), ...t })),
    tier2: view(latest(2)),
    tier3: view(latest(3)),
  };
}
