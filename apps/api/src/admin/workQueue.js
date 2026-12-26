import { logger } from '../lib/logger.js';
import { notify } from '../notifications/index.js';

/**
 * What staff have waiting, per area, and in-app notifications to the staff who can act on it.
 * Each queue names the permission needed to act and the admin page (sidebar item) it belongs
 * to, so the sidebar can badge it and each staff member only sees what they can handle.
 */
export const QUEUES = [
  {
    key: 'tickets',
    permission: 'support.manage',
    nav: '/admin/support',
    count: (db) => db('support_tickets').whereIn('status', ['open', 'awaiting_support']),
  },
  {
    key: 'kycReviews',
    permission: 'kyc.review',
    nav: '/admin/users',
    count: (db) => db('kyc_submissions').where({ status: 'pending' }),
  },
  {
    key: 'deletionRequests',
    permission: 'users.write',
    nav: '/admin/users',
    count: (db) => db('account_deletion_requests').where({ status: 'pending' }),
  },
  {
    key: 'upgradeRequests',
    permission: 'users.write',
    nav: '/admin/users',
    count: (db) => db('tier_requests').where({ status: 'pending' }),
  },
  {
    key: 'refundRequests',
    permission: 'refunds.approve',
    nav: '/admin/transactions',
    count: (db) => db('refund_requests').where({ status: 'pending' }),
  },
  {
    key: 'walletAdjustments',
    permission: 'wallet.credit.approve',
    nav: '/admin/wallet',
    count: (db) => db('manual_adjustments').where({ status: 'pending' }),
  },
  {
    key: 'withdrawals',
    permission: 'withdrawals.approve',
    nav: '/admin/wallet',
    count: (db) => db('withdrawals').where({ status: 'pending' }),
  },
  {
    key: 'giftClaims',
    permission: 'giftshop.manage',
    nav: '/admin/gift-shop',
    count: (db) => db('gift_redemptions').where({ status: 'pending' }),
  },
  {
    key: 'reviews',
    permission: 'content.manage',
    nav: '/admin/content',
    count: (db) => db('reviews').where({ status: 'pending' }),
  },
  {
    key: 'applications',
    permission: 'careers.applications',
    nav: '/admin/applications',
    count: (db) => db('job_applications').where({ status: 'new' }),
  },
];

/** Counts for the queues this staff member can act on, and totals per sidebar page. */
export async function workQueue(db, permissions = []) {
  const have = new Set(permissions);
  const mine = QUEUES.filter((q) => have.has(q.permission));
  const counts = {};
  const byNav = {};
  for (const q of mine) {
    const [{ n }] = await q.count(db).count({ n: '*' });
    counts[q.key] = Number(n);
    byNav[q.nav] = (byNav[q.nav] || 0) + Number(n);
  }
  return { counts, byNav };
}

/** Active staff who hold a permission (through any of their roles). */
export async function staffWith(db, permission) {
  return db('users as u')
    .join('user_roles as ur', 'ur.user_id', 'u.id')
    .join('roles as r', 'r.id', 'ur.role_id')
    .join('role_permissions as rp', 'rp.role_id', 'r.id')
    .join('permissions as p', 'p.id', 'rp.permission_id')
    .where({ 'p.key': permission, 'r.is_staff': true, 'u.status': 'active' })
    .distinct('u.id')
    .pluck('u.id');
}

/**
 * Tell the staff who can act on something (in-app; it appears under the bell). `to` narrows it
 * to particular staff (e.g. a ticket's assignee) when they still hold the permission. Never
 * throws: a notification failure must not fail the customer's request.
 */
export function notifyStaff(db, permission, n, { to = null, except = null } = {}) {
  return (async () => {
    let ids = await staffWith(db, permission);
    if (to?.length) {
      const narrowed = ids.filter((id) => to.map(Number).includes(Number(id)));
      if (narrowed.length) ids = narrowed;
    }
    if (except != null) ids = ids.filter((id) => Number(id) !== Number(except));
    for (const id of ids) await notify(db, id, { category: 'staff', ...n }, { push: false });
  })().catch((err) => logger.warn({ type: n.type, err: err.message }, 'staff notify failed'));
}
