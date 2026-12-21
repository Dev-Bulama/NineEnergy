import { PERMISSIONS, ROLES } from '../../../auth/rbac.js';

/**
 * System roles and permissions (all environments). Re-running syncs system roles to the
 * catalogue: new permissions are granted, nothing else is touched.
 * @param {import('knex').Knex} knex
 */
export async function seed(knex) {
  await knex('permissions')
    .insert(PERMISSIONS.map(([key, label, group]) => ({ key, label, group })))
    .onConflict('key')
    .merge(['label', 'group']);
  const perms = Object.fromEntries(
    (await knex('permissions').select('id', 'key')).map((p) => [p.key, p.id]),
  );

  for (const [name, label, description, isStaff, permissions] of ROLES) {
    await knex('roles')
      .insert({ name, label, description, is_staff: isStaff, is_system: true })
      .onConflict('name')
      .merge(['label', 'description', 'is_staff', 'is_system']);
    const role = await knex('roles').where({ name }).first('id');
    if (permissions.length) {
      await knex('role_permissions')
        .insert(permissions.map((k) => ({ role_id: role.id, permission_id: perms[k] })))
        .onConflict(['role_id', 'permission_id'])
        .ignore();
    }
  }
}
