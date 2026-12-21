/**
 * Direct access to the TEST database from Playwright specs (for arranging state that the
 * admin UI will manage in later stages). Never points at a non-test database.
 */
process.env.NODE_ENV = 'test';
const { createDb } = await import('../../../apps/api/src/db/knex.js');

export const db = createDb();

export async function setHeroStyle(style) {
  const row = await db('cms_blocks').where({ key: 'landing.hero', locale: 'en' }).first();
  const content = typeof row.content === 'string' ? JSON.parse(row.content) : row.content;
  content.style = style;
  await db('cms_blocks')
    .where({ id: row.id })
    .update({ content: JSON.stringify(content) });
}

/** Create a verified user directly (e.g. staff accounts for admin tests). */
export async function createVerifiedUser({ roles = ['customer'], password = 'Passw0rd!x' } = {}) {
  const { createUser } = await import('../../../apps/api/src/auth/users.js');
  const u = randomUser();
  await createUser(db, { ...u, phone: '+234' + u.phone.slice(1), password, roles, verified: true });
  return { ...u, password };
}

let seq = 0;
export function randomUser() {
  seq += 1;
  const n =
    String(Math.floor(Math.random() * 1e6)).padStart(6, '0') + String(seq % 100).padStart(2, '0');
  return {
    firstName: 'Kemi',
    lastName: 'Tester',
    email: `e2e${n}@example.com`,
    phone: `090${n}`,
  };
}
