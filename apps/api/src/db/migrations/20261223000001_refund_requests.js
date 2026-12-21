/**
 * Maker-checker for reconciliation refunds: one staff member asks for a
 * refund, a different one (with refunds.approve) approves it before any money
 * moves. Only one pending request per order is allowed; `pending_key` holds the
 * transaction ID while pending and is cleared on decision, so a unique index
 * enforces that in the database too.
 */
export async function up(knex) {
  await knex.schema.createTable('refund_requests', (t) => {
    t.bigIncrements('id');
    t.bigInteger('transaction_id').unsigned().notNullable().references('transactions.id');
    t.bigInteger('vtpass_transaction_id')
      .unsigned()
      .nullable()
      .references('vtpass_transactions.id');
    t.bigInteger('amount').notNullable(); // kobo, what the customer paid
    t.string('note', 255).notNullable();
    t.enu('status', ['pending', 'approved', 'rejected']).notNullable().defaultTo('pending');
    t.bigInteger('pending_key').unsigned().nullable().unique();
    t.bigInteger('requested_by').unsigned().notNullable().references('users.id');
    t.bigInteger('decided_by').unsigned().nullable().references('users.id');
    t.string('decision_note', 255).nullable();
    t.timestamp('decided_at').nullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.timestamp('updated_at')
      .notNullable()
      .defaultTo(knex.raw('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'));
    t.index(['status', 'created_at']);
    t.index(['transaction_id']);
  });
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('refund_requests');
  await knex('permissions').where({ key: 'refunds.approve' }).del();
}
