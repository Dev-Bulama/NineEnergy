import { DEFAULT_SETTINGS } from '../../../content/defaults.js';

/**
 * Default platform settings. Safe in production (insert-if-missing, no demo data).
 * @param {import('knex').Knex} knex
 */
export async function seed(knex) {
  for (const s of DEFAULT_SETTINGS) {
    await knex('settings')
      .insert({ ...s, value: JSON.stringify(s.value) })
      .onConflict('key')
      .ignore();
  }
}
