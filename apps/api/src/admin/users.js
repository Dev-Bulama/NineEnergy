import { marketerOf } from '../marketers/index.js';
import crypto from 'node:crypto';
import { HttpError } from '../lib/errors.js';
import { parseJson } from '../lib/json.js';
import { hashSecret } from '../lib/passwords.js';
import { removeUpload } from '../lib/uploads.js';
import { audit } from '../auth/audit.js';
import { getAccess } from '../auth/users.js';
import { listSessions, revokeAllSessions } from '../auth/sessions.js';
import { notify, notifyLater } from '../notifications/index.js';
import { getSetting } from '../services/settings.js';
import { serializeTransaction, transactionQuery } from '../orders/serialize.js';
import { serializeSchedule } from '../orders/scheduled.js';
import { spentToday } from '../orders/purchase.js';
import { decideKyc } from '../kyc/index.js';

/**
 * Admin user management: list, profile, status changes, resets, read-only "view as",
 * KYC review and account deletion. Every write is audit-logged by the caller's request.
 */

const name = (u) => `${u.first_name} ${u.last_name}`.trim();
const escapeLike = (q) => `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;

/** Roles for a set of user ids: { [id]: [{name,label,isStaff}] } */
async function rolesFor(db, ids) {
  if (!ids.length) return {};
  const rows = await db('user_roles as ur')
    .join('roles as r', 'r.id', 'ur.role_id')
    .whereIn('ur.user_id', ids)
    .select('ur.user_id', 'r.name', 'r.label', 'r.is_staff');
  const out = {};
  for (const r of rows)
    (out[r.user_id] ||= []).push({ name: r.name, label: r.label, isStaff: Boolean(r.is_staff) });
  return out;
}

function filtered(db, { q, status, kycTier, tier, role, source }) {
  const query = db('users as u').leftJoin('wallets as w', 'w.user_id', 'u.id');
  if (source === 'imported') query.whereNotNull('u.import_run_id');
  if (source === 'unconfirmed') query.where('u.claim_required', true);
  if (status) query.where('u.status', status);
  else query.whereNot('u.status', 'deleted');
  if (kycTier) query.where('u.kyc_tier', kycTier);
  if (tier) query.where('u.tier', tier);
  if (role === 'staff' || role === 'customer') {
    const staffIds = db('user_roles as ur')
      .join('roles as r', 'r.id', 'ur.role_id')
      .where('r.is_staff', true)
      .select('ur.user_id');
    if (role === 'staff') query.whereIn('u.id', staffIds);
    else query.whereNotIn('u.id', staffIds);
  } else if (role) {
    query.whereIn(
      'u.id',
      db('user_roles as ur')
        .join('roles as r', 'r.id', 'ur.role_id')
        .where('r.name', role)
        .select('ur.user_id'),
    );
  }
  if (q) {
    const like = escapeLike(q);
    const digits = q.replace(/\D/g, '');
    query.where((w) => {
      w.where('u.email', 'like', like)
        .orWhereRaw("CONCAT(u.first_name, ' ', u.last_name) LIKE ?", [like])
        .orWhere('u.public_id', q)
        .orWhere('u.customer_id', q.toUpperCase())
        .orWhere('u.referral_code', q.toUpperCase());
      if (digits.length >= 4) w.orWhere('u.phone', 'like', `%${digits.replace(/^0/, '')}%`);
    });
  }
  return query;
}

const SORTS = {
  newest: ['u.id', 'desc'],
  oldest: ['u.id', 'asc'],
  balance: ['balance', 'desc'],
  lastLogin: ['u.last_login_at', 'desc'],
  name: ['u.first_name', 'asc'],
};

/** Paged user list with balance, order count and roles. */
export async function listUsers(db, filters) {
  const { page = 1, pageSize = 25, sort = 'newest' } = filters;
  const base = filtered(db, filters);
  const [{ n }] = await base.clone().count({ n: '*' });
  const [col, dir] = SORTS[sort] || SORTS.newest;
  const rows = await base
    .clone()
    .select(
      'u.id',
      'u.public_id',
      'u.customer_id',
      'u.first_name',
      'u.last_name',
      'u.email',
      'u.phone',
      'u.status',
      'u.kyc_tier',
      'u.tier',
      'u.two_factor_method',
      'u.email_verified_at',
      'u.phone_verified_at',
      'u.last_login_at',
      'u.created_at',
      'u.claim_required',
      db.raw('COALESCE(w.balance, 0) as balance'),
      db.raw(
        "(SELECT COUNT(*) FROM transactions t WHERE t.user_id = u.id AND t.status <> 'initiated') as orders",
      ),
    )
    .orderBy(col, dir)
    .orderBy('u.id', 'desc')
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  const roles = await rolesFor(
    db,
    rows.map((r) => r.id),
  );
  return {
    items: rows.map((u) => listItem(u, roles[u.id] || [])),
    total: Number(n),
    page,
    pageSize,
  };
}

function listItem(u, roles) {
  return {
    id: u.public_id,
    customerId: u.customer_id,
    name: name(u),
    email: u.email,
    phone: u.phone,
    status: u.status,
    kycTier: Number(u.kyc_tier),
    tier: u.tier,
    twoFactor: u.two_factor_method !== 'none',
    verified: Boolean(u.email_verified_at && u.phone_verified_at),
    imported: Boolean(u.claim_required), // from the old app, not confirmed yet
    roles: roles.map((r) => r.name),
    isStaff: roles.some((r) => r.isStaff),
    balance: Number(u.balance),
    orders: Number(u.orders),
    lastLoginAt: u.last_login_at,
    createdAt: u.created_at,
  };
}

/** Every matching user (up to 10k) for CSV export. */
export async function exportUsers(db, filters) {
  const rows = await filtered(db, filters)
    .select(
      'u.id',
      'u.public_id',
      'u.first_name',
      'u.last_name',
      'u.email',
      'u.phone',
      'u.status',
      'u.kyc_tier',
      'u.tier',
      'u.two_factor_method',
      'u.email_verified_at',
      'u.phone_verified_at',
      'u.last_login_at',
      'u.created_at',
      db.raw('COALESCE(w.balance, 0) as balance'),
      db.raw(
        "(SELECT COUNT(*) FROM transactions t WHERE t.user_id = u.id AND t.status <> 'initiated') as orders",
      ),
    )
    .orderBy('u.id', 'desc')
    .limit(10_000);
  const roles = await rolesFor(
    db,
    rows.map((r) => r.id),
  );
  return rows.map((u) => listItem(u, roles[u.id] || []));
}

/** Load the user an action targets, enforcing who may act on whom. */
export async function loadTarget(db, req, publicId, { write = false } = {}) {
  const user = await db('users')
    .where({ public_id: String(publicId).slice(0, 36) })
    .first();
  if (!user) throw new HttpError(404, 'NOT_FOUND', 'User not found.');
  if (write) {
    if (Number(user.id) === Number(req.user.id))
      throw new HttpError(403, 'SELF_ACTION', 'You can’t do this to your own account.');
    if (user.status === 'deleted')
      throw new HttpError(409, 'USER_DELETED', 'This account has been deleted.');
    const access = await getAccess(db, user.id);
    if (access.isStaff && !req.access.permissions.includes('roles.manage'))
      throw new HttpError(
        403,
        'STAFF_ACCOUNT',
        'Only a Super Admin can change another staff account.',
      );
  }
  return user;
}

/** Full profile for the admin user page. Never includes hashes, secrets or ID numbers. */
export async function userDetail(db, publicId, { permissions }) {
  const u = await db('users')
    .where({ public_id: String(publicId).slice(0, 36) })
    .first();
  if (!u) throw new HttpError(404, 'NOT_FOUND', 'User not found.');
  const can = (p) => permissions.includes(p);
  const [access, profile, wallet, pin, referrer] = await Promise.all([
    getAccess(db, u.id),
    db('user_profiles').where({ user_id: u.id }).first(),
    db('wallets').where({ user_id: u.id }).first('balance', 'status'),
    db('transaction_pins').where({ user_id: u.id }).first('failed_attempts', 'locked_until'),
    u.referred_by
      ? db('users').where({ id: u.referred_by }).first('public_id', 'first_name', 'last_name')
      : null,
  ]);
  const byStatus = await db('transactions')
    .where({ user_id: u.id })
    .whereNot('status', 'initiated')
    .select('status')
    .count({ n: '*' })
    .sum({ total: 'total' })
    .groupBy('status');
  const by = Object.fromEntries(
    byStatus.map((r) => [r.status, { n: Number(r.n), total: Number(r.total || 0) }]),
  );
  const finished = ['successful', 'failed', 'reversed'].reduce((s, k) => s + (by[k]?.n || 0), 0);
  const [{ cashback }] = await db('transactions')
    .where({ user_id: u.id })
    .sum({ cashback: 'cashback' });
  const [{ funded }] = await db('wallet_fundings')
    .where({ user_id: u.id, status: 'successful' })
    .sum({ funded: 'amount' });
  const [{ referrals }] = await db('users').where({ referred_by: u.id }).count({ referrals: '*' });

  const kyc = can('kyc.review') || can('users.read') ? await kycFor(db, u.id, can) : [];
  const deletion = await db('account_deletion_requests')
    .where({ user_id: u.id })
    .orderBy('id', 'desc')
    .first();
  const logins = await db('login_history')
    .where({ user_id: u.id })
    .orderBy('id', 'desc')
    .limit(10)
    .select('success', 'reason', 'ip', 'user_agent', 'platform', 'created_at');
  const tiers = await getSetting(db, 'kyc.tiers');
  const now = Date.now();
  return {
    id: u.public_id,
    customerId: u.customer_id,
    firstName: u.first_name,
    lastName: u.last_name,
    name: name(u),
    email: u.email,
    phone: u.phone,
    emailVerified: Boolean(u.email_verified_at),
    phoneVerified: Boolean(u.phone_verified_at),
    imported: Boolean(u.claim_required),
    legacy: parseJson(u.legacy, null),
    status: u.status,
    statusReason: u.status_reason,
    statusChangedAt: u.status_changed_at,
    kycTier: Number(u.kyc_tier),
    kycLabel: tiers[u.kyc_tier]?.label || null,
    dailyLimit: tiers[u.kyc_tier]?.dailyLimit ?? null,
    spentToday: await spentToday(db, u.id),
    tier: u.tier,
    roles: access.roles,
    isStaff: access.isStaff,
    twoFactorMethod: u.two_factor_method,
    hasPin: Boolean(pin),
    pinLocked: Boolean(pin?.locked_until && new Date(pin.locked_until).getTime() > now),
    loginLocked: Boolean(u.locked_until && new Date(u.locked_until).getTime() > now),
    failedLogins: Number(u.failed_login_count),
    referralCode: u.referral_code,
    referredBy: referrer ? { id: referrer.public_id, name: name(referrer) } : null,
    marketer: await marketerOf(db, u.id),
    referrals: Number(referrals),
    avatarUrl: profile?.avatar_url || null,
    address: profile
      ? [profile.address, profile.city, profile.state].filter(Boolean).join(', ') || null
      : null,
    dateOfBirth: profile?.date_of_birth || null,
    wallet: { balance: Number(wallet?.balance || 0), status: wallet?.status || 'active' },
    stats: {
      orders: Object.values(by).reduce((s, v) => s + v.n, 0),
      successful: by.successful?.n || 0,
      failed: (by.failed?.n || 0) + (by.reversed?.n || 0),
      pending: (by.pending?.n || 0) + (by.processing?.n || 0),
      successRate: finished ? Math.round(((by.successful?.n || 0) / finished) * 1000) / 10 : null,
      spent: by.successful?.total || 0,
      funded: Number(funded || 0),
      cashback: Number(cashback || 0),
    },
    kyc,
    deletion: deletion
      ? {
          id: Number(deletion.id),
          status: deletion.status,
          reason: deletion.reason,
          walletBalance: Number(deletion.wallet_balance),
          createdAt: deletion.created_at,
          handledAt: deletion.handled_at,
        }
      : null,
    sessions: await listSessions(db, u.id),
    logins: logins.map((l) => ({
      success: Boolean(l.success),
      reason: l.reason,
      ip: l.ip,
      userAgent: l.user_agent,
      platform: l.platform,
      at: l.created_at,
    })),
    lastLoginAt: u.last_login_at,
    createdAt: u.created_at,
  };
}

async function kycFor(db, userId, can) {
  const rows = await db('kyc_submissions as k')
    .leftJoin('users as r', 'r.id', 'k.reviewed_by')
    .where('k.user_id', userId)
    .orderBy('k.id', 'desc')
    .limit(10)
    .select('k.*', 'r.first_name as reviewer_first', 'r.last_name as reviewer_last');
  return rows.map((k) => kycView(k, { documents: can('kyc.review') }));
}

function kycView(k, { documents }) {
  return {
    id: Number(k.id),
    tier: Number(k.tier),
    idType: k.id_type,
    last4: k.id_last4,
    provider: k.provider,
    status: k.status,
    message: k.message,
    matchedName: k.matched_name,
    address: [k.address, k.city, k.state].filter(Boolean).join(', ') || null,
    documents: documents
      ? (parseJson(k.documents) || []).map((d) => ({
          id: d.id,
          kind: d.kind,
          name: d.name,
          mime: d.mime,
          size: d.size,
          url: `/api/v1/uploads/${d.id}`,
        }))
      : [],
    reviewNote: k.review_note,
    reviewedBy: k.reviewer_first ? `${k.reviewer_first} ${k.reviewer_last}` : null,
    reviewedAt: k.reviewed_at,
    createdAt: k.created_at,
  };
}

/** A user's orders, newest first. */
export async function userTransactions(db, userId, { status, page = 1, pageSize = 20 }) {
  const q = transactionQuery(db).where('t.user_id', userId).whereNot('t.status', 'initiated');
  if (status) q.where('t.status', status);
  const [{ n }] = await q.clone().clearSelect().count({ n: '*' });
  const rows = await q
    .orderBy('t.id', 'desc')
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return { items: rows.map((t) => serializeTransaction(t)), total: Number(n), page, pageSize };
}

const STATUS_COPY = {
  suspended: {
    title: 'Your account is suspended',
    body: (r) =>
      `We’ve suspended your The Nine Energy account${r ? `: ${r}` : ''}. Contact support if you think this is a mistake.`,
  },
  banned: {
    title: 'Your account has been closed',
    body: (r) =>
      `We’ve closed your The Nine Energy account${r ? `: ${r}` : ''}. Contact support if you have questions about your balance.`,
  },
  active: {
    title: 'Your account is active again',
    body: () => 'You can sign in and use The Nine Energy again.',
  },
};

/** Suspend, ban or reactivate. Suspending or banning signs the user out everywhere. */
export async function setStatus(db, req, target, { status, reason }) {
  if (target.status === status)
    throw new HttpError(409, 'NO_CHANGE', `This account is already ${status}.`);
  const before = { status: target.status, reason: target.status_reason };
  await db.transaction(async (trx) => {
    await trx('users')
      .where({ id: target.id })
      .update({
        status,
        status_reason: status === 'active' ? null : reason,
        status_changed_at: new Date(),
        ...(status === 'active' ? {} : { token_version: db.raw('token_version + 1') }),
      });
    if (status !== 'active') await revokeAllSessions(trx, target.id, { reason: `admin_${status}` });
    await audit(trx, req, {
      action: `users.${status === 'active' ? 'reactivate' : status === 'banned' ? 'ban' : 'suspend'}`,
      entityType: 'user',
      entityId: target.public_id,
      before,
      after: { status, reason: reason || null },
    });
  });
  const copy = STATUS_COPY[status];
  notifyLater(
    db,
    target.id,
    { category: 'security', type: `account_${status}`, title: copy.title, body: copy.body(reason) },
    { always: true, email: true },
  );
  return { status };
}

/** Clear sign-in and PIN lockouts. */
export async function unlockUser(db, req, target) {
  await db('users').where({ id: target.id }).update({ locked_until: null, failed_login_count: 0 });
  await db('transaction_pins')
    .where({ user_id: target.id })
    .update({ locked_until: null, failed_attempts: 0 });
  await audit(db, req, { action: 'users.unlock', entityType: 'user', entityId: target.public_id });
  return { ok: true };
}

/** Turn off two-step sign-in (lost phone). Signs the user out everywhere. */
export async function resetTwoFactor(db, req, target, { reason }) {
  if (target.two_factor_method === 'none')
    throw new HttpError(409, 'NO_CHANGE', 'Two-step sign-in is already off.');
  await db.transaction(async (trx) => {
    await trx('users')
      .where({ id: target.id })
      .update({
        two_factor_method: 'none',
        totp_secret_enc: null,
        recovery_codes: null,
        totp_last_step: null,
        token_version: db.raw('token_version + 1'),
      });
    await trx('user_devices')
      .where({ user_id: target.id })
      .update({ trust_token_hash: null, trusted_until: null });
    await revokeAllSessions(trx, target.id, { reason: 'admin_2fa_reset' });
    await audit(trx, req, {
      action: 'users.reset_2fa',
      entityType: 'user',
      entityId: target.public_id,
      before: { method: target.two_factor_method },
      after: { method: 'none', reason },
    });
  });
  notifyLater(
    db,
    target.id,
    {
      category: 'security',
      type: 'two_factor_reset',
      title: 'Two-step sign-in turned off',
      body: 'Our support team turned off two-step sign-in on your account at your request. Turn it back on in Settings › Security.',
      link: '/app/settings/security',
    },
    { always: true, email: true },
  );
  return { ok: true };
}

/** Remove the transaction PIN; the user sets a new one with their password. */
export async function resetPin(db, req, target, { reason }) {
  const n = await db('transaction_pins').where({ user_id: target.id }).del();
  if (!n) throw new HttpError(409, 'NO_CHANGE', 'This user hasn’t set a PIN.');
  await audit(db, req, {
    action: 'users.reset_pin',
    entityType: 'user',
    entityId: target.public_id,
    after: { reason },
  });
  notifyLater(
    db,
    target.id,
    {
      category: 'security',
      type: 'pin_reset',
      title: 'Transaction PIN reset',
      body: 'Our support team reset your transaction PIN at your request. Set a new one before your next purchase.',
      link: '/app/settings/security',
    },
    { always: true, email: true },
  );
  return { ok: true };
}

/** Edit name, pricing tier or KYC tier. */
export async function updateUser(db, req, target, input) {
  const map = {
    firstName: 'first_name',
    lastName: 'last_name',
    tier: 'tier',
    kycTier: 'kyc_tier',
  };
  const before = {};
  const after = {};
  const patch = {};
  for (const [k, col] of Object.entries(map)) {
    if (input[k] === undefined || input[k] === target[col]) continue;
    if (k === 'kycTier' && Number(input[k]) === Number(target.kyc_tier)) continue;
    before[k] = target[col];
    after[k] = input[k];
    patch[col] = input[k];
  }
  if (!Object.keys(patch).length) return { changed: [] };
  await db('users').where({ id: target.id }).update(patch);
  await audit(db, req, {
    action: 'users.update',
    entityType: 'user',
    entityId: target.public_id,
    before,
    after: { ...after, reason: input.reason || null },
  });
  if (after.kycTier !== undefined)
    notifyLater(db, target.id, {
      category: 'support',
      type: 'kyc_tier_changed',
      title: `Your account is now Tier ${after.kycTier}`,
      body: 'Your verification tier changed, and with it your daily limit. See Settings › Verification.',
      link: '/app/settings/verification',
    });
  return { changed: Object.keys(after) };
}

/**
 * Read-only snapshot of what the user sees: balance, stats, recent orders, beneficiaries,
 * schedules, tickets and notifications. Token/PIN secrets are never included.
 */
export async function viewAs(db, req, target) {
  const uid = target.id;
  const [wallet, recent, beneficiaries, schedules, tickets, notifications] = await Promise.all([
    db('wallets').where({ user_id: uid }).first('balance'),
    transactionQuery(db).where('t.user_id', uid).orderBy('t.id', 'desc').limit(8),
    db('beneficiaries as b')
      .join('services as s', 's.id', 'b.service_id')
      .where('b.user_id', uid)
      .orderBy('b.last_used_at', 'desc')
      .limit(10)
      .select('b.beneficiary', 'b.nickname', 'b.last_used_at', 's.name as service'),
    db('scheduled_purchases as p')
      .join('services as s', 's.id', 'p.service_id')
      .where('p.user_id', uid)
      .whereIn('p.status', ['active', 'paused'])
      .orderBy('p.next_run_at')
      .limit(10)
      .select('p.*', 's.name as service_name', 's.code as service_code'),
    db('support_tickets')
      .where({ user_id: uid })
      .orderBy('last_message_at', 'desc')
      .limit(5)
      .select('reference', 'subject', 'status', 'last_message_at'),
    db('notifications')
      .where({ user_id: uid })
      .orderBy('id', 'desc')
      .limit(8)
      .select('title', 'body', 'category', 'read_at', 'created_at'),
  ]);
  const tiers = await getSetting(db, 'kyc.tiers');
  await audit(db, req, {
    action: 'users.view_as',
    entityType: 'user',
    entityId: target.public_id,
  });
  return {
    user: { id: target.public_id, firstName: target.first_name, name: name(target) },
    balance: Number(wallet?.balance || 0),
    limits: {
      tier: Number(target.kyc_tier),
      label: tiers[target.kyc_tier]?.label,
      dailyLimit: tiers[target.kyc_tier]?.dailyLimit ?? null,
      spentToday: await spentToday(db, uid),
    },
    recent: recent.map((t) => serializeTransaction(t)),
    beneficiaries: beneficiaries.map((b) => ({
      service: b.service,
      beneficiary: b.beneficiary,
      nickname: b.nickname,
      lastUsedAt: b.last_used_at,
    })),
    schedules: schedules.map((s) => {
      const v = serializeSchedule(s);
      return {
        id: v.id,
        label: v.label,
        service: s.service_name,
        beneficiary: v.beneficiary,
        frequency: v.frequency,
        nextRunAt: v.nextRunAt,
        status: v.status,
      };
    }),
    tickets: tickets.map((t) => ({
      reference: t.reference,
      subject: t.subject,
      status: t.status,
      lastMessageAt: t.last_message_at,
    })),
    notifications: notifications.map((n) => ({
      title: n.title,
      body: n.body,
      category: n.category,
      read: Boolean(n.read_at),
      createdAt: n.created_at,
    })),
  };
}

// ── KYC review queue ──

export async function kycQueue(db, { status = 'pending', tier, page = 1, pageSize = 25 }) {
  const q = db('kyc_submissions as k')
    .join('users as u', 'u.id', 'k.user_id')
    .leftJoin('users as r', 'r.id', 'k.reviewed_by');
  if (status !== 'all') q.where('k.status', status);
  if (tier) q.where('k.tier', tier);
  const [{ n }] = await q.clone().count({ n: '*' });
  const rows = await q
    .orderBy('k.id', status === 'pending' ? 'asc' : 'desc')
    .limit(pageSize)
    .offset((page - 1) * pageSize)
    .select(
      'k.*',
      'u.public_id as user_public_id',
      'u.first_name',
      'u.last_name',
      'u.email',
      'u.kyc_tier as user_tier',
      'r.first_name as reviewer_first',
      'r.last_name as reviewer_last',
    );
  return {
    items: rows.map((k) => ({
      ...kycView(k, { documents: true }),
      user: {
        id: k.user_public_id,
        name: `${k.first_name} ${k.last_name}`,
        email: k.email,
        kycTier: Number(k.user_tier),
      },
    })),
    total: Number(n),
    page,
    pageSize,
  };
}

export async function reviewKyc(db, req, id, { approve, note }) {
  if (!approve && !note)
    throw new HttpError(422, 'VALIDATION_ERROR', 'Give the customer a reason.', {
      fields: { note: 'Required when rejecting' },
    });
  const sub = await db('kyc_submissions as k')
    .join('users as u', 'u.id', 'k.user_id')
    .where('k.id', id)
    .first('k.status', 'k.tier', 'u.public_id');
  if (!sub) throw new HttpError(404, 'NOT_FOUND', 'Submission not found.');
  const out = await decideKyc(db, id, { approve, note }, req.user);
  await audit(db, req, {
    action: approve ? 'kyc.approve' : 'kyc.reject',
    entityType: 'kyc_submission',
    entityId: id,
    before: { status: sub.status },
    after: { status: out.status, tier: Number(sub.tier), user: sub.public_id, note: note || null },
  });
  return out;
}

// ── Account deletion requests ──

export async function deletionRequests(db, { status = 'pending' }) {
  const q = db('account_deletion_requests as d')
    .join('users as u', 'u.id', 'd.user_id')
    .leftJoin('wallets as w', 'w.user_id', 'u.id')
    .leftJoin('users as h', 'h.id', 'd.handled_by');
  if (status !== 'all') q.where('d.status', status);
  const rows = await q
    .orderBy('d.id', status === 'pending' ? 'asc' : 'desc')
    .limit(200)
    .select(
      'd.*',
      'u.public_id',
      'u.first_name',
      'u.last_name',
      'u.email',
      'u.status as user_status',
      db.raw('COALESCE(w.balance, 0) as current_balance'),
      'h.first_name as handler_first',
      'h.last_name as handler_last',
    );
  return {
    items: rows.map((d) => ({
      id: Number(d.id),
      status: d.status,
      reason: d.reason,
      walletBalanceAtRequest: Number(d.wallet_balance),
      walletBalance: Number(d.current_balance),
      user: {
        id: d.public_id,
        name: `${d.first_name} ${d.last_name}`,
        email: d.email,
        status: d.user_status,
      },
      handledBy: d.handler_first ? `${d.handler_first} ${d.handler_last}` : null,
      handledAt: d.handled_at,
      createdAt: d.created_at,
    })),
  };
}

async function pendingDeletion(db, id) {
  const d = await db('account_deletion_requests').where({ id }).first();
  if (!d) throw new HttpError(404, 'NOT_FOUND', 'Request not found.');
  if (d.status !== 'pending')
    throw new HttpError(409, 'ALREADY_DECIDED', `This request was already ${d.status}.`);
  return d;
}

/** Decline a deletion request (for example an open dispute). The user is told why. */
export async function rejectDeletion(db, req, id, { reason }) {
  const d = await pendingDeletion(db, id);
  const user = await db('users').where({ id: d.user_id }).first();
  await db('account_deletion_requests')
    .where({ id })
    .update({ status: 'rejected', handled_by: req.user.id, handled_at: new Date() });
  await db('users').where({ id: d.user_id }).update({ deletion_requested_at: null });
  await audit(db, req, {
    action: 'users.deletion_reject',
    entityType: 'user',
    entityId: user.public_id,
    after: { request: Number(id), reason },
  });
  notifyLater(
    db,
    d.user_id,
    {
      category: 'security',
      type: 'deletion_rejected',
      title: 'We couldn’t delete your account yet',
      body: `We couldn’t complete your deletion request: ${reason}. Contact support to sort it out.`,
      link: '/app/support',
    },
    { always: true, email: true },
  );
  return { status: 'rejected' };
}

/**
 * Complete a deletion request. The wallet must be empty (refund or settle it first).
 * Personal details are anonymised and access removed; transactions, the ledger and KYC
 * records stay for the retention period financial regulation requires.
 */
export async function completeDeletion(db, req, id) {
  const d = await pendingDeletion(db, id);
  const user = await db('users').where({ id: d.user_id }).first();
  if (Number(user.id) === Number(req.user.id))
    throw new HttpError(403, 'SELF_ACTION', 'You can’t delete your own account here.');
  const wallet = await db('wallets').where({ user_id: user.id }).first('balance');
  if (Number(wallet?.balance || 0) !== 0)
    throw new HttpError(
      409,
      'WALLET_NOT_EMPTY',
      'Settle the wallet balance first (refund it to the customer or adjust it to zero).',
    );
  const access = await getAccess(db, user.id);
  if (access.isStaff)
    throw new HttpError(409, 'STAFF_ACCOUNT', 'Remove this person’s staff roles first.');

  // Tell them before their contact details are gone.
  await notify(
    db,
    user.id,
    {
      category: 'security',
      type: 'account_deleted',
      title: 'Your account has been deleted',
      body: 'We’ve deleted your The Nine Energy account and personal details as you asked. We keep transaction records for as long as the law requires.',
    },
    { always: true, email: true },
  ).catch(() => {});

  const uploads = await db('uploads')
    .where({ owner_id: user.id })
    .whereIn('purpose', ['avatar', 'avatar_customer']);
  const passwordHash = await hashSecret(crypto.randomBytes(32).toString('hex'));
  await db.transaction(async (trx) => {
    await trx('users')
      .where({ id: user.id })
      .update({
        status: 'deleted',
        status_reason: 'Deleted at the customer’s request',
        status_changed_at: new Date(),
        first_name: 'Deleted',
        last_name: 'user',
        email: `deleted-${user.public_id}@deleted.invalid`,
        phone: `deleted-${user.id}`.slice(0, 20),
        password_hash: passwordHash,
        two_factor_method: 'none',
        totp_secret_enc: null,
        recovery_codes: null,
        token_version: db.raw('token_version + 1'),
        deletion_requested_at: null,
      });
    await trx('user_profiles').where({ user_id: user.id }).update({
      avatar_url: null,
      customer_avatar_url: null,
      date_of_birth: null,
      address: null,
      city: null,
      state: null,
      preferences: null,
    });
    await trx('beneficiaries').where({ user_id: user.id }).del();
    await trx('user_devices').where({ user_id: user.id }).del();
    await trx('notifications').where({ user_id: user.id }).del();
    await trx('transaction_pins').where({ user_id: user.id }).del();
    await trx('scheduled_purchases')
      .where({ user_id: user.id })
      .whereIn('status', ['active', 'paused'])
      .update({ status: 'cancelled' });
    await revokeAllSessions(trx, user.id, { reason: 'account_deleted' });
    await trx('account_deletion_requests')
      .where({ id })
      .update({ status: 'completed', handled_by: req.user.id, handled_at: new Date() });
    await audit(trx, req, {
      action: 'users.deletion_complete',
      entityType: 'user',
      entityId: user.public_id,
      after: { request: Number(id) },
    });
  });
  for (const up of uploads) await removeUpload(db, up).catch(() => {});
  return { status: 'completed' };
}
