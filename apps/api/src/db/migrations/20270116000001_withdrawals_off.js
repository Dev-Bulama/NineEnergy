/**
 * Withdrawals of earnings are switched off for now (the owner's call). Turn them back on in
 * Admin › Settings › Platform › Withdrawals of earnings; nothing is deleted.
 */
export async function up(knex) {
  const row = await knex('settings').where({ key: 'withdrawals' }).first('value');
  if (!row) return;
  const value = typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
  await knex('settings')
    .where({ key: 'withdrawals' })
    .update({ value: JSON.stringify({ ...value, enabled: false }) });
}

export async function down() {}
