/**
 * Internal staff messaging: conversations between staff (one-to-one or a small group,
 * optionally about a support ticket) and announcements to all staff or one role, with read
 * receipts and acknowledgements.
 */
export async function up(knex) {
  await knex.schema.createTable('staff_threads', (t) => {
    t.bigIncrements('id');
    t.uuid('public_id').notNullable().unique();
    t.enu('kind', ['conversation', 'announcement']).notNullable();
    t.string('subject', 150).notNullable();
    t.string('audience', 60).nullable(); // announcements: 'all' or 'role:<name>'
    t.string('ticket_reference', 20).nullable();
    t.bigInteger('created_by').unsigned().notNullable().references('users.id');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.timestamp('last_message_at').notNullable().defaultTo(knex.fn.now());
    t.bigInteger('last_message_id').unsigned().nullable();
  });
  await knex.schema.createTable('staff_thread_members', (t) => {
    t.bigInteger('thread_id')
      .unsigned()
      .notNullable()
      .references('staff_threads.id')
      .onDelete('CASCADE');
    t.bigInteger('user_id').unsigned().notNullable().references('users.id');
    t.timestamp('last_read_at').nullable();
    // Exact read tracking (timestamps are only to the second).
    t.bigInteger('last_read_message_id').unsigned().nullable();
    t.timestamp('acknowledged_at').nullable();
    t.primary(['thread_id', 'user_id']);
    t.index(['user_id']);
  });
  await knex.schema.createTable('staff_messages', (t) => {
    t.bigIncrements('id');
    t.bigInteger('thread_id')
      .unsigned()
      .notNullable()
      .references('staff_threads.id')
      .onDelete('CASCADE');
    t.bigInteger('author_id').unsigned().notNullable().references('users.id');
    t.text('body').notNullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['thread_id', 'id']);
  });
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('staff_messages');
  await knex.schema.dropTableIfExists('staff_thread_members');
  await knex.schema.dropTableIfExists('staff_threads');
}
