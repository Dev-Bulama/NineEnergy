/**
 * Purchases made inside a third-party chat widget, as reported by the widget's provider to
 * POST /api/v1/integrations/chat-orders. Kept apart from wallet transactions: no money moved
 * through The Nine Energy, these are records only.
 */
export async function up(knex) {
  await knex.schema.createTable('chat_orders', (t) => {
    t.bigIncrements('id');
    t.uuid('public_id').notNullable().unique();
    t.string('external_reference', 80).notNullable().unique(); // the provider's order id
    t.bigInteger('user_id').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.string('customer_name', 120).nullable();
    t.string('phone', 20).nullable(); // E.164 when it's a Nigerian mobile number
    t.string('email', 190).nullable();
    t.string('service', 80).notNullable();
    t.string('product', 150).nullable();
    t.string('beneficiary', 80).nullable();
    t.bigInteger('amount').notNullable(); // kobo
    t.enu('status', ['pending', 'successful', 'failed', 'refunded']).notNullable();
    t.timestamp('paid_at').nullable();
    t.text('raw').nullable(); // JSON as received (capped)
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.timestamp('updated_at').notNullable().defaultTo(knex.fn.now());
    t.index(['user_id', 'created_at']);
    t.index(['created_at']);
    t.index(['phone']);
  });
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('chat_orders');
}
