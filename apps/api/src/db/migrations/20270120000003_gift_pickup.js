/**
 * Physical gifts are collected at the office, not delivered: the gift shop setting gains the
 * pickup address and opening hours (blank = use the contact address and hours).
 */
export async function up(knex) {
  const row = await knex('settings').where({ key: 'giftShop' }).first('value');
  if (!row) return;
  const value = typeof row.value === 'string' ? JSON.parse(row.value) : row.value || {};
  await knex('settings')
    .where({ key: 'giftShop' })
    .update({ value: JSON.stringify({ pickupAddress: '', pickupHours: '', ...value }) });
}

export async function down(knex) {
  const row = await knex('settings').where({ key: 'giftShop' }).first('value');
  if (!row) return;
  const value = typeof row.value === 'string' ? JSON.parse(row.value) : row.value || {};
  delete value.pickupAddress;
  delete value.pickupHours;
  await knex('settings')
    .where({ key: 'giftShop' })
    .update({ value: JSON.stringify(value) });
}
