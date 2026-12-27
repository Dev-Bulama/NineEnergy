/** Gift vouchers: when each recipient was told (notification delivered in the app). */
export async function up(knex) {
  await knex.schema.alterTable('gift_voucher_grants', (t) => {
    t.timestamp('notified_at').nullable();
  });
}

export async function down(knex) {
  await knex.schema.alterTable('gift_voucher_grants', (t) => {
    t.dropColumn('notified_at');
  });
}
