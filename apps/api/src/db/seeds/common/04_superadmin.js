import { env } from '../../../config/env.js';
import { createUser } from '../../../auth/users.js';
import { passwordSchema, phoneSchema } from '@nine/shared';

/**
 * First Super Admin from SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD / SUPERADMIN_PHONE.
 * Runs only when those are set and no super admin exists yet. The account must enrol 2FA at
 * first sign-in (auth.staffRequire2fa).
 * @param {import('knex').Knex} knex
 */
export async function seed(knex) {
  if (!env.SUPERADMIN_EMAIL || !env.SUPERADMIN_PASSWORD || !env.SUPERADMIN_PHONE) return;
  const exists = await knex('user_roles')
    .join('roles', 'roles.id', 'user_roles.role_id')
    .where('roles.name', 'super_admin')
    .first('user_roles.user_id');
  if (exists) return;
  const password = passwordSchema.parse(env.SUPERADMIN_PASSWORD);
  const phone = phoneSchema.parse(env.SUPERADMIN_PHONE);
  await createUser(knex, {
    firstName: 'Super',
    lastName: 'Admin',
    email: env.SUPERADMIN_EMAIL.trim().toLowerCase(),
    phone,
    password,
    roles: ['super_admin'],
    verified: true,
  });
  console.log(`Super admin created: ${env.SUPERADMIN_EMAIL}`);
}
