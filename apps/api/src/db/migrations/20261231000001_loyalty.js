/**
 * Stage 11: loyalty points (off until the admin switches them on).
 * loyalty_points is a points ledger: one signed row per earn, redemption or reversal.
 */
export async function up(knex) {
  await knex.schema.createTable('loyalty_points', (t) => {
    t.bigIncrements('id');
    t.bigInteger('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.enu('type', ['earn', 'redeem', 'reverse']).notNullable();
    t.integer('points').notNullable(); // + earned, − redeemed or reversed
    t.bigInteger('transaction_id')
      .unsigned()
      .nullable()
      .references('transactions.id')
      .onDelete('SET NULL');
    t.bigInteger('value').notNullable().defaultTo(0); // kobo credited, for redemptions
    t.string('description', 200).notNullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.unique(['transaction_id', 'type']); // one earn and one reversal per order
    t.index(['user_id', 'id']);
  });
  await knex.raw(
    "ALTER TABLE ledger_transactions MODIFY type ENUM('funding','purchase','refund','manual_credit','manual_debit','reversal','bonus','fee','settlement','cashback','cashback_reversal','referral','loyalty') NOT NULL",
  );
  // Stored feature flags gain loyalty: false so the admin form keeps validating.
  const row = await knex('settings').where({ key: 'features' }).first();
  if (row) {
    const value = typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
    if (!('loyalty' in value))
      await knex('settings')
        .where({ key: 'features' })
        .update({ value: JSON.stringify({ ...value, loyalty: false }) });
  }
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('loyalty_points');
  const [{ n }] = await knex('ledger_transactions')
    .whereNotIn('type', [
      'funding',
      'purchase',
      'refund',
      'manual_credit',
      'manual_debit',
      'reversal',
      'bonus',
      'fee',
      'settlement',
      'cashback',
      'cashback_reversal',
      'referral',
    ])
    .count({ n: '*' });
  if (Number(n) === 0)
    await knex.raw(
      "ALTER TABLE ledger_transactions MODIFY type ENUM('funding','purchase','refund','manual_credit','manual_debit','reversal','bonus','fee','settlement','cashback','cashback_reversal','referral') NOT NULL",
    );
  const row = await knex('settings').where({ key: 'features' }).first();
  if (row) {
    const { loyalty: _drop, ...rest } =
      typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
    await knex('settings')
      .where({ key: 'features' })
      .update({ value: JSON.stringify(rest) });
  }
}
