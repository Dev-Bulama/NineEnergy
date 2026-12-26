import { z } from 'zod';
import { HttpError } from '../lib/errors.js';
import { notifyLater } from '../notifications/index.js';
import { notifyStaff } from '../admin/workQueue.js';

/** Customers ask to become an agent or reseller; staff approve or decline. */

export const tierRequestSchema = z
  .object({
    tier: z.enum(['agent', 'reseller']),
    businessName: z.string().trim().min(2, 'Enter your business name').max(120),
    monthlyVolume: z.enum(['under_500k', '500k_2m', '2m_10m', 'over_10m']).optional().nullable(),
    useCase: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

export const VOLUME_LABEL = {
  under_500k: 'Under ₦500,000',
  '500k_2m': '₦500,000 – ₦2 million',
  '2m_10m': '₦2 million – ₦10 million',
  over_10m: 'Over ₦10 million',
};

const serialize = (r) => ({
  id: Number(r.id),
  tier: r.tier,
  businessName: r.business_name,
  monthlyVolume: r.monthly_volume,
  useCase: r.use_case,
  status: r.status,
  reviewNote: r.review_note,
  reviewedAt: r.reviewed_at,
  createdAt: r.created_at,
});

export async function myTierRequest(db, userId) {
  const r = await db('tier_requests').where({ user_id: userId }).orderBy('id', 'desc').first();
  return r ? serialize(r) : null;
}

export async function requestTier(db, user, input) {
  const data = tierRequestSchema.parse(input);
  if (user.tier === 'reseller' || user.tier === data.tier)
    throw new HttpError(409, 'ALREADY_TIER', 'Your account already has this level.');
  const open = await db('tier_requests').where({ user_id: user.id, status: 'pending' }).first();
  if (open)
    throw new HttpError(409, 'REQUEST_PENDING', 'You already have a request waiting for review.');
  const [id] = await db('tier_requests').insert({
    user_id: user.id,
    tier: data.tier,
    business_name: data.businessName,
    monthly_volume: data.monthlyVolume || null,
    use_case: data.useCase || null,
  });
  notifyStaff(db, 'users.write', {
    type: 'staff.upgrade_request',
    title: `Upgrade request: ${data.tier}`,
    body: `${data.businessName} asked to become ${data.tier === 'reseller' ? 'a reseller' : 'an agent'}.`,
    link: '/admin/users/upgrades',
  });
  return serialize(await db('tier_requests').where({ id }).first());
}

export async function cancelTierRequest(db, userId) {
  const n = await db('tier_requests')
    .where({ user_id: userId, status: 'pending' })
    .update({ status: 'cancelled', updated_at: new Date() });
  if (!n) throw new HttpError(404, 'NOT_FOUND', 'No request is waiting.');
}

export async function listTierRequests(db, { status = 'pending', page = 1, pageSize = 25 } = {}) {
  const base = db('tier_requests as r')
    .join('users as u', 'u.id', 'r.user_id')
    .where('r.status', status);
  const [{ n }] = await base.clone().count({ n: '*' });
  const rows = await base
    .select(
      'r.*',
      'u.public_id',
      'u.first_name',
      'u.last_name',
      'u.email',
      'u.tier as current_tier',
      'u.kyc_tier',
    )
    .orderBy('r.id', status === 'pending' ? 'asc' : 'desc')
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return {
    items: rows.map((r) => ({
      ...serialize(r),
      user: {
        id: r.public_id,
        name: `${r.first_name} ${r.last_name}`.trim(),
        email: r.email,
        tier: r.current_tier,
        kycTier: Number(r.kyc_tier),
      },
    })),
    total: Number(n),
    page,
    pageSize,
  };
}

/** Approve (sets the pricing tier) or decline. Returns {before, after} for the audit log. */
export async function decideTierRequest(db, id, { approve, note, actorId }) {
  return db
    .transaction(async (trx) => {
      const r = await trx('tier_requests')
        .where({ id: Number(id) || 0 })
        .forUpdate()
        .first();
      if (!r) throw new HttpError(404, 'NOT_FOUND', 'Request not found.');
      if (r.status !== 'pending')
        throw new HttpError(409, 'ALREADY_DECIDED', 'This request has already been decided.');
      const user = await trx('users').where({ id: r.user_id }).first('id', 'tier', 'public_id');
      await trx('tier_requests')
        .where({ id: r.id })
        .update({
          status: approve ? 'approved' : 'rejected',
          reviewed_by: actorId,
          review_note: note || null,
          reviewed_at: new Date(),
          updated_at: new Date(),
        });
      if (approve) await trx('users').where({ id: r.user_id }).update({ tier: r.tier });
      return { request: r, user };
    })
    .then(({ request, user }) => {
      const label = request.tier === 'reseller' ? 'reseller' : 'agent';
      notifyLater(
        db,
        user.id,
        approve
          ? {
              category: 'support',
              type: 'tier.approved',
              title: `You’re now an ${label === 'agent' ? 'agent' : 'reseller'}`,
              body: `Your ${label} prices are on, and you can create API keys in Settings › Developers.`,
              link: '/app/settings/developers',
            }
          : {
              category: 'support',
              type: 'tier.rejected',
              title: 'Your upgrade request was declined',
              body: note || `We couldn’t approve your ${label} request this time.`,
              link: '/app/settings/developers',
            },
        { email: true },
      );
      return {
        before: { status: 'pending', tier: user.tier, user: user.public_id },
        after: {
          status: approve ? 'approved' : 'rejected',
          tier: approve ? request.tier : user.tier,
          user: user.public_id,
          note: note || null,
        },
      };
    });
}
