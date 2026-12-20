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
