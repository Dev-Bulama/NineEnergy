import { verificationPolicy, needsVerification } from '../services/settings.js';
import crypto from 'node:crypto';
import { normalizeNgPhone } from '@nine/shared';
import { hashSecret } from '../lib/passwords.js';
import { parseJson } from '../lib/json.js';
import { ensureWallet } from '../wallet/ledger.js';

const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I

export function newReferralCode(len = 8) {
  let s = '';
  for (let i = 0; i < len; i++) s += REF_ALPHABET[crypto.randomInt(REF_ALPHABET.length)];
  return s;
}

/** Customer ID shown to the user and support: NE + 8 digits. */
export const newCustomerId = () => `NE${crypto.randomInt(10_000_000, 100_000_000)}`;

/**
 * Create a user with roles (default: customer). Used by signup, seeds and admin tools.
 * @returns {Promise<number>} user id
 */
export async function createUser(
  db,
  {
    firstName,
    lastName,
    email,
    phone,
    password,
    roles = ['customer'],
    verified = false,
    referredBy = null,
    passwordHash: givenHash = null, // the import passes one random hash for a whole file
    extra = {},
  },
) {
  const passwordHash = givenHash || (await hashSecret(password));
  return db.transaction(async (trx) => {
    let referralCode;
    for (let i = 0; i < 5; i++) {
      referralCode = newReferralCode();
      if (!(await trx('users').where({ referral_code: referralCode }).first('id'))) break;
    }
    let customerId;
    for (let i = 0; i < 10; i++) {
      customerId = newCustomerId();
      if (!(await trx('users').where({ customer_id: customerId }).first('id'))) break;
    }
    const now = new Date();
    const [id] = await trx('users').insert({
      public_id: crypto.randomUUID(),
      customer_id: customerId,
      first_name: firstName,
      last_name: lastName,
      email,
      phone,
      password_hash: passwordHash,
      referral_code: referralCode,
      referred_by: referredBy,
      terms_accepted_at: now,
      email_verified_at: verified ? now : null,
      phone_verified_at: verified ? now : null,
      ...extra,
    });
    await trx('user_profiles').insert({ user_id: id });
    const roleRows = await trx('roles').whereIn('name', roles).select('id');
    if (roleRows.length !== roles.length) throw new Error(`Unknown role in ${roles.join(',')}`);
    await trx('user_roles').insert(roleRows.map((r) => ({ user_id: id, role_id: r.id })));
    await ensureWallet(trx, Number(id));
    return Number(id);
  });
}

/** Find by email (case-insensitive) or Nigerian phone in any common format. */
export function findByIdentifier(db, identifier) {
  const id = String(identifier).trim();
  if (id.includes('@')) return db('users').where({ email: id.toLowerCase() }).first();
  const phone = normalizeNgPhone(id);
  return phone ? db('users').where({ phone }).first() : Promise.resolve(undefined);
}

/** Roles, staff flag and permission keys for a user. */
export async function getAccess(db, userId) {
  const roles = await db('user_roles')
    .join('roles', 'roles.id', 'user_roles.role_id')
    .where('user_roles.user_id', userId)
    .select('roles.id', 'roles.name', 'roles.is_staff');
  const perms = roles.length
    ? await db('role_permissions')
        .join('permissions', 'permissions.id', 'role_permissions.permission_id')
        .whereIn(
          'role_permissions.role_id',
          roles.map((r) => r.id),
        )
        .distinct('permissions.key')
    : [];
  return {
    roles: roles.map((r) => r.name),
    isStaff: roles.some((r) => Boolean(r.is_staff)),
    permissions: perms.map((p) => p.key).sort(),
  };
}

/** Safe public shape of a user (never hashes, secrets or internal ids). */
export async function serializeUser(db, user) {
  const policy = await verificationPolicy(db);
  const access = await getAccess(db, user.id);
  const pin = await db('transaction_pins').where({ user_id: user.id }).first('user_id');
  const profile = await db('user_profiles')
    .where({ user_id: user.id })
    .first('avatar_url', 'customer_avatar_url');
  const emailVerified = Boolean(user.email_verified_at);
  const phoneVerified = Boolean(user.phone_verified_at);
  return {
    id: user.public_id,
    customerId: user.customer_id,
    firstName: user.first_name,
    lastName: user.last_name,
    email: user.email,
    phone: user.phone,
    emailVerified,
    phoneVerified,
    needsVerification: needsVerification(user, policy),
    // What this site asks customers to verify (the Verify page shows only these).
    verificationRequired: policy,
    twoFactorMethod: user.two_factor_method,
    recoveryCodesLeft: (parseJson(user.recovery_codes) || []).length,
    hasPin: Boolean(pin),
    referralCode: user.referral_code,
    kycTier: Number(user.kyc_tier || 1),
    pricingTier: user.tier || 'customer',
    avatarUrl: profile?.avatar_url || null,
    // Staff only: the photo shown on the customer side (the main one is for the admin console).
    customerAvatarUrl: profile?.customer_avatar_url || null,
    deletionRequestedAt: user.deletion_requested_at || null,
    status: user.status,
    createdAt: user.created_at,
    ...access,
  };
}
