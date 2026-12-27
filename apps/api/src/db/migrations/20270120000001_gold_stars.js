/**
 * Gold Stars (off by default): 5 stars per customer that go blank → black → blue → gold, one
 * step per qualifying wallet funding (15 steps). All gold, the customer posts an entry into the
 * open draw and the stars reset. Every step and entry is kept so staff can follow it all.
 */
export async function up(knex) {
  await knex.schema.createTable('star_cards', (t) => {
    t.bigInteger('user_id').unsigned().primary().references('users.id').onDelete('CASCADE');
    t.tinyint('steps', 2).unsigned().notNullable().defaultTo(0); // 0–15
    t.integer('entries').unsigned().notNullable().defaultTo(0); // completed journeys
    t.timestamps(true, true);
    t.index(['updated_at']);
  });
  await knex.schema.createTable('star_draws', (t) => {
    t.bigIncrements('id');
    t.uuid('public_id').notNullable().unique();
    t.string('title', 100).notNullable();
    t.string('prize', 500).notNullable();
    t.integer('winners').unsigned().notNullable().defaultTo(1);
    t.timestamp('closes_at').notNullable();
    t.enu('status', ['open', 'drawn']).notNullable().defaultTo('open');
    t.bigInteger('created_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.bigInteger('drawn_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.timestamp('drawn_at').nullable();
    t.timestamps(true, true);
    t.index(['status', 'closes_at']);
  });
  await knex.schema.createTable('star_entries', (t) => {
    t.bigIncrements('id');
    t.uuid('public_id').notNullable().unique();
    t.bigInteger('draw_id').unsigned().notNullable().references('star_draws.id');
    t.bigInteger('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.boolean('is_winner').notNullable().defaultTo(false);
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['draw_id']);
    t.index(['user_id', 'id']);
  });
  await knex.schema.createTable('star_events', (t) => {
    t.bigIncrements('id');
    t.bigInteger('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.enu('kind', ['star', 'funding_full', 'entry']).notNullable();
    t.tinyint('steps_after', 2).unsigned().notNullable();
    t.bigInteger('funding_id').unsigned().nullable().unique().references('wallet_fundings.id');
    t.bigInteger('entry_id').unsigned().nullable().references('star_entries.id');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['user_id', 'id']);
  });
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('star_events');
  await knex.schema.dropTableIfExists('star_entries');
  await knex.schema.dropTableIfExists('star_draws');
  await knex.schema.dropTableIfExists('star_cards');
}
