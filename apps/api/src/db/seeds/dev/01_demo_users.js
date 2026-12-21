import { env } from '../../../config/env.js';
import { createUser } from '../../../auth/users.js';

/**
 * Demo accounts for local development ONLY (never production — see knexfile + guard below).
 * All share the password `Demo12345`. Staff accounts are seeded without 2FA so you can sign
 * in; you'll be asked to enrol an authenticator on first admin sign-in.
 * @param {import('knex').Knex} knex
 */
export const DEMO_PASSWORD = 'Demo12345';
export const DEMO_USERS = [
  {
    firstName: 'Ada',
    lastName: 'Customer',
    email: 'customer@nine.test',
    phone: '+2348030000001',
    roles: ['customer'],
  },
  {
    firstName: 'Musa',
    lastName: 'Admin',
    email: 'admin@nine.test',
    phone: '+2348030000002',
    roles: ['super_admin'],
  },
  {
    firstName: 'Funmi',
    lastName: 'Support',
    email: 'support@nine.test',
    phone: '+2348030000003',
    roles: ['support'],
  },
];

export async function seed(knex) {
  if (env.isProd) throw new Error('Refusing to seed demo users in production');
  for (const u of DEMO_USERS) {
    if (await knex('users').where({ email: u.email }).first('id')) continue;
    await createUser(knex, { ...u, password: DEMO_PASSWORD, verified: true });
  }
}
