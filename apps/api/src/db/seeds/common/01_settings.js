/**
 * Default platform settings. Safe in production (idempotent upsert, no demo data).
 * @param {import('knex').Knex} knex
 */
export async function seed(knex) {
  const defaults = [
    { key: 'site.name', value: 'The Nine Energy', is_public: true },
    { key: 'site.tagline', value: 'Oil • Gas • Electricity', is_public: true },
    { key: 'site.timezone', value: 'Africa/Lagos', is_public: true },
    { key: 'site.currency', value: 'NGN', is_public: true },
    { key: 'content.version', value: 1, is_public: true },
    { key: 'maintenance.enabled', value: false, is_public: true },
  ];
  for (const s of defaults) {
    await knex('settings')
      .insert({ ...s, value: JSON.stringify(s.value) })
      .onConflict('key')
      .ignore();
  }
}
