/**
 * Internal notes on support tickets: staff-only messages that customers never see (no email,
 * no notification, not in the customer's ticket view).
 */
export async function up(knex) {
  await knex.schema.alterTable('ticket_messages', (t) => {
    t.boolean('internal').notNullable().defaultTo(false);
  });
}

export async function down(knex) {
  await knex.schema.alterTable('ticket_messages', (t) => {
    t.dropColumn('internal');
  });
}
