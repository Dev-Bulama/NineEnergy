/**
 * Stage 11b: bulk purchase. An agent uploads a CSV of airtime or data top-ups, checks the
 * preview, confirms once with the PIN, and the rows are bought one by one in the background.
 */
export async function up(knex) {
  await knex.schema.createTable('bulk_batches', (t) => {
    t.bigIncrements('id');
    t.uuid('public_id').notNullable().unique();
    t.bigInteger('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.enu('category', ['airtime', 'data']).notNullable();
    t.string('file_name', 120).nullable();
    t.enu('status', ['draft', 'queued', 'processing', 'completed', 'cancelled'])
      .notNullable()
      .defaultTo('draft');
    t.integer('rows_total').unsigned().notNullable().defaultTo(0);
    t.integer('rows_valid').unsigned().notNullable().defaultTo(0);
    t.bigInteger('total').notNullable().defaultTo(0); // kobo, valid rows at preview prices
    t.timestamp('confirmed_at').nullable();
    t.timestamp('completed_at').nullable();
    t.timestamps(true, true);
    t.index(['user_id', 'id']);
    t.index(['status']);
  });
  await knex.schema.createTable('bulk_items', (t) => {
    t.bigIncrements('id');
    t.bigInteger('batch_id')
      .unsigned()
      .notNullable()
      .references('bulk_batches.id')
      .onDelete('CASCADE');
    t.integer('line').unsigned().notNullable();
    t.string('phone', 20).nullable();
    t.string('network', 20).nullable();
    t.string('service_code', 80).nullable();
    t.string('variation_code', 120).nullable();
    t.string('plan_name', 200).nullable();
    t.bigInteger('amount').nullable(); // face value (kobo)
    t.bigInteger('total').nullable(); // price at preview (kobo)
    t.enu('status', [
      'invalid',
      'ready',
      'processing',
      'successful',
      'pending',
      'failed',
      'skipped',
    ]).notNullable();
    t.string('error', 300).nullable();
    t.bigInteger('transaction_id')
      .unsigned()
      .nullable()
      .references('transactions.id')
      .onDelete('SET NULL');
    t.index(['batch_id', 'status']);
  });
  await knex.raw(
    "ALTER TABLE transactions MODIFY channel ENUM('web','ios','android','api','admin','schedule','bulk') NOT NULL DEFAULT 'web'",
  );
  await knex.schema.alterTable('transactions', (t) => {
    t.bigInteger('bulk_batch_id')
      .unsigned()
      .nullable()
      .references('bulk_batches.id')
      .onDelete('SET NULL');
  });
}

export async function down(knex) {
  await knex.schema.alterTable('transactions', (t) => {
    t.dropForeign(['bulk_batch_id']);
    t.dropColumn('bulk_batch_id');
  });
  await knex('transactions').where({ channel: 'bulk' }).update({ channel: 'api' });
  await knex.raw(
    "ALTER TABLE transactions MODIFY channel ENUM('web','ios','android','api','admin','schedule') NOT NULL DEFAULT 'web'",
  );
  await knex.schema.dropTable('bulk_items');
  await knex.schema.dropTable('bulk_batches');
}
