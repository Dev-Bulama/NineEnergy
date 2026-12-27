import crypto from 'node:crypto';
import { z } from 'zod';
import { normalizeNgPhone } from '@nine/shared';
import { HttpError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { env } from '../config/env.js';
import { audit } from '../auth/audit.js';
import { createUser, getAccess } from '../auth/users.js';
import { issueCode } from '../auth/codes.js';
import { sendEmail } from '../messaging/index.js';
import { setStaffRoles } from './roles.js';

/**
 * Admin › Admin management: invite admins and staff, give each one a role (what they can see
 * and do), a job title and a clearance level, and remove their access. Someone who isn't a
 * Super Admin can only invite or change admins below their own clearance level, and only give
 * roles that hold no more than their own permissions.
 */

export const CLEARANCE = [
  [1, 'Level 1 · Basic'],
  [2, 'Level 2 · Standard'],
  [3, 'Level 3 · Elevated'],
  [4, 'Level 4 · High'],
  [5, 'Level 5 · Full'],
];
const INVITE_DAYS = 7;

const phone = z
  .string()
  .trim()
  .max(20)
  .optional()
  .transform((v, ctx) => {
    if (!v) return null;
    const p = normalizeNgPhone(v);
    if (!p) ctx.addIssue({ code: 'custom', message: 'Enter a Nigerian mobile number' });
    return p;
  });
const role = z.string().regex(/^[a-z][a-z0-9_]{1,39}$/, 'Pick an admin type');
const clearance = z.number().int().min(1).max(5);
const title = z.string().trim().min(2, 'Enter their job title').max(100);

export const inviteSchema = z
  .object({
    firstName: z.string().trim().min(1, 'Required').max(80),
    lastName: z.string().trim().min(1, 'Required').max(80),
    email: z.string().trim().toLowerCase().email('Enter a valid email address').max(190),
    phone,
    role,
    clearance,
    title,
    sendInvite: z.boolean().default(true),
  })
  .strict();

export const updateSchema = z
  .object({ role: role.optional(), clearance: clearance.optional(), title: title.optional() })
  .strict();

const fullName = (u) => `${u.first_name} ${u.last_name}`.trim();

async function myClearance(db, req) {
  if (req.access.roles.includes('super_admin')) return 6; // above every level
  const p = await db('staff_profiles').where({ user_id: req.user.id }).first('clearance');
  return Number(p?.clearance || 1);
}

/** Refuse what the acting admin may not do to `target` (a staff_profiles-shaped level). */
async function checkReach(db, req, { level, roleName }) {
  const mine = await myClearance(db, req);
  if (level >= mine)
    throw new HttpError(
      403,
      'CLEARANCE',
      'You can only manage admins below your own clearance level.',
      { fields: { clearance: 'Above what you can give' } },
    );
  if (!roleName) return;
  if (req.access.roles.includes('super_admin')) return;
  const r = await db('roles').where({ name: roleName, is_staff: true }).first('id');
  if (!r) return; // setStaffRoles reports unknown roles
  const perms = await db('role_permissions as rp')
    .join('permissions as p', 'p.id', 'rp.permission_id')
    .where('rp.role_id', r.id)
    .pluck('p.key');
  const have = new Set(req.access.permissions);
  if (roleName === 'super_admin' || perms.some((p) => !have.has(p)))
    throw new HttpError(
      403,
      'ROLE_TOO_HIGH',
      'You can’t give a role with more access than yours.',
      {
        fields: { role: 'More access than yours' },
      },
    );
}

async function sendInvite(db, user, { inviter, roleLabel }) {
  const { code: token } = await issueCode(db, {
    userId: user.id,
    channel: 'email',
    destination: user.email,
    purpose: 'password_reset',
    ttlMinutes: INVITE_DAYS * 24 * 60,
    long: true,
  });
  const url = `${env.APP_URL}/reset-password?token=${encodeURIComponent(token)}`;
  sendEmail(user.email, 'staff_invite', {
    url,
    name: user.first_name,
    inviter,
    role: roleLabel,
  }).catch((err) => logger.warn({ err: err.message }, 'staff invite email failed'));
}

export async function listAdmins(db) {
  const rows = await db('users as u')
    .join('user_roles as ur', 'ur.user_id', 'u.id')
    .join('roles as r', 'r.id', 'ur.role_id')
    .leftJoin('staff_profiles as sp', 'sp.user_id', 'u.id')
    .leftJoin('users as inv', 'inv.id', 'sp.invited_by')
    .where('r.is_staff', true)
    .whereNot('u.status', 'deleted')
    .select(
      'u.id',
      'u.public_id',
      'u.first_name',
      'u.last_name',
      'u.email',
      'u.phone',
      'u.status',
      'u.two_factor_method',
      'u.last_login_at',
      'u.created_at',
      'r.name as role_name',
      'r.label as role_label',
      'sp.job_title',
      'sp.clearance',
      'sp.invited_at',
      db.raw("CONCAT(inv.first_name, ' ', inv.last_name) as invited_by_name"),
    )
    .orderBy('u.first_name')
    .orderBy('u.last_name');
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.id))
      map.set(r.id, {
        id: r.public_id,
        firstName: r.first_name,
        lastName: r.last_name,
        name: fullName(r),
        email: r.email,
        phone: r.phone,
        status: r.status !== 'active' ? r.status : r.last_login_at ? 'active' : 'invited',
        twoFactor: r.two_factor_method !== 'none',
        lastLoginAt: r.last_login_at,
        title: r.job_title,
        clearance: Number(r.clearance || 1),
        invitedAt: r.invited_at,
        invitedBy: r.invited_by_name,
        roles: [],
      });
    map.get(r.id).roles.push({ name: r.role_name, label: r.role_label });
  }
  return { items: [...map.values()], clearance: CLEARANCE };
}

export async function inviteAdmin(db, req, body) {
  const input = inviteSchema.parse(body);
  await checkReach(db, req, { level: input.clearance, roleName: input.role });
  const staffRole = await db('roles').where({ name: input.role, is_staff: true }).first();
  if (!staffRole)
    throw new HttpError(422, 'VALIDATION_ERROR', 'Pick an admin type.', {
      fields: { role: 'Unknown admin type' },
    });
  let user = await db('users').where({ email: input.email }).first();
  if (user && user.status === 'deleted')
    throw new HttpError(409, 'ACCOUNT_DELETED', 'That account was deleted. Use another email.', {
      fields: { email: 'Account deleted' },
    });
  if (user && (await getAccess(db, user.id)).isStaff)
    throw new HttpError(409, 'ALREADY_ADMIN', 'This person is already an admin.', {
      fields: { email: 'Already an admin' },
    });
  if (input.phone) {
    const taken = await db('users').where({ phone: input.phone }).first('id', 'email');
    if (taken && (!user || Number(taken.id) !== Number(user.id)))
      throw new HttpError(409, 'PHONE_TAKEN', 'Another account uses this phone number.', {
        fields: { phone: 'Used by another account' },
      });
  }

  const isNew = !user;
  if (isNew) {
    const id = await createUser(db, {
      firstName: input.firstName,
      lastName: input.lastName,
      email: input.email,
      phone: input.phone,
      // Nobody knows this password: the invitation link sets theirs.
      password: crypto.randomBytes(32).toString('base64url'),
      verified: true,
    });
    user = await db('users').where({ id }).first();
  } else if (input.phone && !user.phone) {
    await db('users').where({ id: user.id }).update({ phone: input.phone });
  }

  // Gives the role (audited as staff.roles) and tells existing customers they're now staff.
  await setStaffRoles(
    db,
    req,
    { userId: user.public_id, roles: [input.role] },
    { quiet: isNew && input.sendInvite },
  );
  await db('staff_profiles')
    .insert({
      user_id: user.id,
      job_title: input.title,
      clearance: input.clearance,
      invited_by: req.user.id,
      invited_at: new Date(),
    })
    .onConflict('user_id')
    .merge(['job_title', 'clearance', 'invited_by', 'invited_at']);
  const inviter = await db('users').where({ id: req.user.id }).first('first_name', 'last_name');
  if (input.sendInvite && isNew)
    await sendInvite(db, user, { inviter: fullName(inviter), roleLabel: staffRole.label });
  await audit(db, req, {
    action: 'staff.invite',
    entityType: 'user',
    entityId: user.public_id,
    after: {
      role: input.role,
      title: input.title,
      clearance: input.clearance,
      newAccount: isNew,
      invitationEmail: Boolean(input.sendInvite && isNew),
    },
  });
  return (await listAdmins(db)).items.find((a) => a.id === user.public_id);
}

async function findAdmin(db, publicId) {
  const user = await db('users').where({ public_id: publicId }).first();
  if (!user || user.status === 'deleted' || !(await getAccess(db, user.id)).isStaff)
    throw new HttpError(404, 'NOT_FOUND', 'Admin not found.');
  const p = await db('staff_profiles').where({ user_id: user.id }).first();
  return { user, profile: p, level: Number(p?.clearance || 1) };
}

export async function updateAdmin(db, req, publicId, body) {
  const input = updateSchema.parse(body);
  const { user, profile, level } = await findAdmin(db, publicId);
  if (Number(user.id) === Number(req.user.id))
    throw new HttpError(403, 'SELF_ACTION', 'Ask another admin to change your own access.');
  await checkReach(db, req, { level, roleName: input.role });
  if (input.clearance) await checkReach(db, req, { level: input.clearance });
  if (input.role) await setStaffRoles(db, req, { userId: user.public_id, roles: [input.role] });
  const changes = {
    ...(input.title !== undefined && { job_title: input.title }),
    ...(input.clearance !== undefined && { clearance: input.clearance }),
  };
  if (Object.keys(changes).length) {
    await db('staff_profiles')
      .insert({ user_id: user.id, clearance: 1, ...changes })
      .onConflict('user_id')
      .merge(Object.keys(changes));
    await audit(db, req, {
      action: 'staff.profile',
      entityType: 'user',
      entityId: user.public_id,
      before: { title: profile?.job_title ?? null, clearance: level },
      after: changes,
    });
  }
  return (await listAdmins(db)).items.find((a) => a.id === user.public_id);
}

/** Take away admin access (their customer account stays). */
export async function removeAdmin(db, req, publicId) {
  const { user, level } = await findAdmin(db, publicId);
  if (Number(user.id) === Number(req.user.id))
    throw new HttpError(403, 'SELF_ACTION', 'Ask another admin to remove your access.');
  await checkReach(db, req, { level });
  await setStaffRoles(db, req, { userId: user.public_id, roles: [] });
}

export async function resendInvite(db, req, publicId) {
  const { user, level } = await findAdmin(db, publicId);
  await checkReach(db, req, { level });
  if (user.last_login_at) throw new HttpError(409, 'ALREADY_JOINED', 'They’ve already signed in.');
  const access = await getAccess(db, user.id);
  const r = await db('roles').whereIn('name', access.roles).where('is_staff', true).first('label');
  const inviter = await db('users').where({ id: req.user.id }).first('first_name', 'last_name');
  await sendInvite(db, user, { inviter: fullName(inviter), roleLabel: r?.label });
  await audit(db, req, { action: 'staff.invite_resend', entityType: 'user', entityId: publicId });
}

export async function exportAdmins(db) {
  const { items } = await listAdmins(db);
  const level = Object.fromEntries(CLEARANCE);
  return items.map((a) => [
    a.firstName,
    a.lastName,
    a.email,
    a.phone || '',
    a.roles.map((r) => r.label).join('; '),
    a.title || '',
    level[a.clearance] || a.clearance,
    a.status,
    a.twoFactor ? 'yes' : 'no',
    a.lastLoginAt ? new Date(a.lastLoginAt).toISOString() : '',
    a.invitedBy || '',
  ]);
}
export const EXPORT_HEADER = [
  'First name',
  'Last name',
  'Email',
  'Phone',
  'Admin type',
  'Role title',
  'Clearance',
  'Status',
  'Two-step sign-in',
  'Last sign-in',
  'Invited by',
];
