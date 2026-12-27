import { HttpError } from '../lib/errors.js';
import { audit } from '../auth/audit.js';
import { PERMISSIONS, SUPER_ADMIN_ONLY } from '../auth/rbac.js';
import { getAccess } from '../auth/users.js';
import { notifyLater } from '../notifications/index.js';

/**
 * Admin › Roles & staff. Rules:
 * - Super Admin is fixed (all permissions) and only a Super Admin can grant or remove it.
 * - Other system roles can have their permissions edited but not be renamed or deleted.
 * - Custom roles can be deleted once nobody holds them.
 * - Nobody changes their own roles, and the last active Super Admin can't be removed.
 * - Losing all staff roles signs the person out everywhere.
 */

const name = (u) => `${u.first_name} ${u.last_name}`.trim();

export function permissionCatalogue() {
  const groups = {};
  for (const [key, label, group] of PERMISSIONS)
    if (!SUPER_ADMIN_ONLY.includes(key)) (groups[group] ||= []).push({ key, label });
  return Object.entries(groups).map(([group, items]) => ({ group, items }));
}

export async function listRoles(db) {
  const [roles, perms, counts] = await Promise.all([
    db('roles').orderBy([{ column: 'is_system', order: 'desc' }, 'id']),
    db('role_permissions as rp')
      .join('permissions as p', 'p.id', 'rp.permission_id')
      .select('rp.role_id', 'p.key'),
    db('user_roles as ur')
      .join('users as u', 'u.id', 'ur.user_id')
      .whereNot('u.status', 'deleted')
      .groupBy('ur.role_id')
      .select('ur.role_id')
      .count({ n: '*' }),
  ]);
  const byRole = {};
  for (const p of perms) (byRole[p.role_id] ||= []).push(p.key);
  const members = Object.fromEntries(counts.map((c) => [c.role_id, Number(c.n)]));
  return {
    permissions: permissionCatalogue(),
    items: roles.map((r) => ({
      id: r.id,
      name: r.name,
      label: r.label,
      description: r.description,
      isSystem: Boolean(r.is_system),
      isStaff: Boolean(r.is_staff),
      locked: r.name === 'super_admin' || r.name === 'customer',
      permissions: (byRole[r.id] || []).sort(),
      members: members[r.id] || 0,
    })),
  };
}

async function getRole(db, id) {
  const r = (await listRoles(db)).items.find((x) => x.id === Number(id));
  if (!r) throw new HttpError(404, 'NOT_FOUND', 'Role not found.');
  return r;
}

async function setPermissions(trx, roleId, keys) {
  if (keys.some((k) => SUPER_ADMIN_ONLY.includes(k)))
    throw new HttpError(422, 'VALIDATION_ERROR', 'Only Super Admin can manage scripts.', {
      fields: { permissions: 'Scripts can only be managed by Super Admin' },
    });
  const ids = await trx('permissions').whereIn('key', keys).select('id');
  if (ids.length !== new Set(keys).size)
    throw new HttpError(422, 'VALIDATION_ERROR', 'Unknown permission.', {
      fields: { permissions: 'Unknown permission' },
    });
  await trx('role_permissions').where({ role_id: roleId }).del();
  if (ids.length)
    await trx('role_permissions').insert(
      ids.map((p) => ({ role_id: roleId, permission_id: p.id })),
    );
}

export async function createRole(db, req, { name: roleName, label, description, permissions }) {
  if (await db('roles').where({ name: roleName }).first('id'))
    throw new HttpError(409, 'ROLE_EXISTS', 'A role with that name exists.', {
      fields: { name: 'Already taken' },
    });
  const id = await db.transaction(async (trx) => {
    const [rid] = await trx('roles').insert({
      name: roleName,
      label,
      description: description || null,
      is_system: false,
      is_staff: true,
    });
    await setPermissions(trx, rid, permissions);
    return rid;
  });
  const after = await getRole(db, id);
  await audit(db, req, { action: 'role.create', entityType: 'role', entityId: id, after });
  return after;
}

export async function updateRole(db, req, id, input) {
  const before = await getRole(db, id);
  if (before.locked) throw new HttpError(409, 'ROLE_LOCKED', `${before.label} can’t be edited.`);
  if (before.isSystem && (input.label !== undefined || input.description !== undefined))
    throw new HttpError(
      409,
      'ROLE_LOCKED',
      'Built-in roles keep their name; you can change their permissions.',
    );
  await db.transaction(async (trx) => {
    const row = {};
    if (input.label !== undefined) row.label = input.label;
    if (input.description !== undefined) row.description = input.description || null;
    if (Object.keys(row).length) await trx('roles').where({ id }).update(row);
    if (input.permissions) await setPermissions(trx, id, input.permissions);
  });
  const after = await getRole(db, id);
  await audit(db, req, { action: 'role.update', entityType: 'role', entityId: id, before, after });
  return after;
}

export async function deleteRole(db, req, id) {
  const before = await getRole(db, id);
  if (before.isSystem) throw new HttpError(409, 'ROLE_LOCKED', 'Built-in roles can’t be deleted.');
  if (before.members > 0)
    throw new HttpError(409, 'ROLE_IN_USE', 'Remove this role from everyone who has it first.');
  await db('roles').where({ id }).del();
  await audit(db, req, { action: 'role.delete', entityType: 'role', entityId: id, before });
}

// ── Staff ──

export async function listStaff(db) {
  const rows = await db('users as u')
    .join('user_roles as ur', 'ur.user_id', 'u.id')
    .join('roles as r', 'r.id', 'ur.role_id')
    .where('r.is_staff', true)
    .whereNot('u.status', 'deleted')
    .select(
      'u.id',
      'u.public_id',
      'u.first_name',
      'u.last_name',
      'u.email',
      'u.status',
      'u.two_factor_method',
      'u.last_login_at',
      'r.name as role_name',
      'r.label as role_label',
    )
    .orderBy('u.first_name');
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.id))
      map.set(r.id, {
        id: r.public_id,
        name: name(r),
        email: r.email,
        status: r.status,
        twoFactor: r.two_factor_method !== 'none',
        lastLoginAt: r.last_login_at,
        roles: [],
      });
    map.get(r.id).roles.push({ name: r.role_name, label: r.role_label });
  }
  return { items: [...map.values()] };
}

async function superAdminCount(db) {
  const [{ n }] = await db('user_roles as ur')
    .join('roles as r', 'r.id', 'ur.role_id')
    .join('users as u', 'u.id', 'ur.user_id')
    .where({ 'r.name': 'super_admin', 'u.status': 'active' })
    .count({ n: '*' });
  return Number(n);
}

/**
 * Replace a person's staff roles. Customer role stays as is. `email` finds an existing account
 * (staff sign up like customers, then get roles here).
 */
export async function setStaffRoles(
  db,
  req,
  { userId, email, roles: roleNames },
  { quiet = false } = {},
) {
  const user = userId
    ? await db('users').where({ public_id: userId }).first()
    : await db('users')
        .where({ email: String(email).toLowerCase() })
        .first();
  if (!user || user.status === 'deleted')
    throw new HttpError(
      404,
      'NOT_FOUND',
      'No account with that email. Ask them to sign up first.',
      {
        fields: { email: 'No account found' },
      },
    );
  if (Number(user.id) === Number(req.user.id))
    throw new HttpError(403, 'SELF_ACTION', 'Ask another admin to change your own roles.');
  if (user.status !== 'active')
    throw new HttpError(409, 'ACCOUNT_INACTIVE', 'This account is suspended or banned.');

  const wanted = await db('roles').whereIn('name', roleNames).where('is_staff', true);
  if (wanted.length !== new Set(roleNames).size)
    throw new HttpError(422, 'VALIDATION_ERROR', 'Unknown staff role.', {
      fields: { roles: 'Unknown role' },
    });
  const before = await getAccess(db, user.id);
  const iAmSuper = req.access.roles.includes('super_admin');
  const touchesSuper = before.roles.includes('super_admin') !== roleNames.includes('super_admin');
  if (touchesSuper && !iAmSuper)
    throw new HttpError(403, 'FORBIDDEN', 'Only a Super Admin can grant or remove Super Admin.');
  if (
    before.roles.includes('super_admin') &&
    !roleNames.includes('super_admin') &&
    (await superAdminCount(db)) <= 1
  )
    throw new HttpError(409, 'LAST_SUPER_ADMIN', 'There must always be at least one Super Admin.');

  await db.transaction(async (trx) => {
    const staffRoleIds = trx('roles').where('is_staff', true).select('id');
    await trx('user_roles').where({ user_id: user.id }).whereIn('role_id', staffRoleIds).del();
    if (wanted.length)
      await trx('user_roles').insert(wanted.map((r) => ({ user_id: user.id, role_id: r.id })));
    if (!wanted.length) {
      // No longer staff: end every session so admin access stops now, not at token expiry.
      await trx('users').where({ id: user.id }).increment('token_version', 1);
      await trx('refresh_tokens')
        .where({ user_id: user.id })
        .whereNull('revoked_at')
        .update({ revoked_at: trx.fn.now(), revoked_reason: 'staff_removed' });
    }
  });
  const after = await getAccess(db, user.id);
  await audit(db, req, {
    action: 'staff.roles',
    entityType: 'user',
    entityId: user.public_id,
    before: { roles: before.roles },
    after: { roles: after.roles },
  });
  if (!before.isStaff && after.isStaff && !quiet)
    notifyLater(
      db,
      user.id,
      {
        category: 'security',
        type: 'staff_access',
        title: 'You now have admin access',
        body: 'Sign in at /admin. You’ll need to set up two-step sign-in first.',
        link: '/admin',
      },
      { email: true, always: true },
    );
  return {
    id: user.public_id,
    name: name(user),
    email: user.email,
    roles: after.roles,
    isStaff: after.isStaff,
  };
}
