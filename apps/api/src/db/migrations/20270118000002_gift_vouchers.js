/**
 * Gift vouchers: staff send gift points to many customers at once (e.g. everyone who joined in
 * 2026). One staff member creates the send; a different one approves it. Each customer then
 * claims their own voucher before the claim-by date; claiming adds the points to their gift
 * points (spent only in the gift shop).
 */
const REASONS = "'purchase','purchase_reversed','redeem','refund','adjust'";

export async function up(knex) {
  await knex.schema.createTable('gift_vouchers', (t) => {
    t.bigIncrements('id');
    t.uuid('public_id').notNullable().unique();
    t.string('title', 80).notNullable();
    t.string('message', 500).nullable();
    t.integer('points').unsigned().notNullable();
    t.json('audience').notNullable(); // {type:'all'} | {type:'joined',from,to} | {type:'list',...}
    t.date('claim_by').notNullable(); // last day to claim (Lagos)
    t.enu('status', ['pending', 'approved', 'rejected', 'cancelled'])
      .notNullable()
      .defaultTo('pending');
    t.integer('recipients').unsigned().notNullable().defaultTo(0); // fixed at approval
    t.bigInteger('created_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.bigInteger('approved_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.timestamp('approved_at').nullable();
    t.string('note', 500).nullable(); // why it was rejected
    t.timestamps(true, true);
    t.index(['status', 'id']);
  });
  await knex.schema.createTable('gift_voucher_grants', (t) => {
    t.bigIncrements('id');
    t.bigInteger('voucher_id').unsigned().notNullable().references('gift_vouchers.id');
    t.bigInteger('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.timestamp('claimed_at').nullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.unique(['voucher_id', 'user_id']);
    t.index(['user_id', 'claimed_at']);
  });
  await knex.raw(`ALTER TABLE gift_points MODIFY reason ENUM(${REASONS},'voucher') NOT NULL`);
}

export async function down(knex) {
  await knex('gift_points').where({ reason: 'voucher' }).del();
  await knex.raw(`ALTER TABLE gift_points MODIFY reason ENUM(${REASONS}) NOT NULL`);
  await knex.schema.dropTableIfExists('gift_voucher_grants');
  await knex.schema.dropTableIfExists('gift_vouchers');
}
