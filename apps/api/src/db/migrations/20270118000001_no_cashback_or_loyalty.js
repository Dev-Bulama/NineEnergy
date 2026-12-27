/**
 * Cashback and loyalty points (points into wallet money) are removed: gift points, spent only
 * in the gift shop, are the one reward. Rules are switched off, not deleted, and everything
 * already paid or earned stays as history.
 */
const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);

export async function up(knex) {
  await knex('cashback_rules').update({ is_active: false });
  const row = await knex('settings').where({ key: 'features' }).first();
  if (row) {
    const value = parse(row.value) || {};
    if ('loyalty' in value) {
      delete value.loyalty;
      await knex('settings')
        .where({ key: 'features' })
        .update({ value: JSON.stringify(value) });
    }
  }
  await knex('settings').where({ key: 'loyalty' }).del();
}

export async function down() {
  // Rules stay off; switching cashback back on is a decision, not a rollback.
}
