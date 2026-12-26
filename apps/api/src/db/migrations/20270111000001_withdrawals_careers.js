/**
 * Withdrawals of earnings to a bank account, and job applications for careers.
 *
 * Withdrawals: only money a customer earned (referral rewards and cashback) can leave. A
 * request moves the amount and the fee out of the wallet into "payouts pending" at once; an
 * approver sends it (Paystack Transfer) or marks it paid by hand, or rejects it, which puts
 * everything back.
 */
const BASE =
  "'funding','purchase','refund','manual_credit','manual_debit','reversal','bonus','fee','settlement','cashback','cashback_reversal','referral','loyalty'";

export async function up(knex) {
  await knex.schema.createTable('withdrawals', (t) => {
    t.bigIncrements('id');
    t.string('reference', 40).notNullable().unique();
    t.bigInteger('user_id').unsigned().notNullable().references('users.id');
    t.bigInteger('amount').notNullable(); // kobo sent to the bank
    t.bigInteger('fee').notNullable(); // kobo kept as income
    t.string('bank_code', 20).notNullable();
    t.string('bank_name', 120).notNullable();
    t.string('account_number', 20).notNullable();
    t.string('account_name', 150).notNullable();
    t.enu('status', ['pending', 'processing', 'paid', 'rejected', 'failed'])
      .notNullable()
      .defaultTo('pending');
    t.enu('method', ['paystack', 'manual']).nullable();
    t.string('transfer_code', 60).nullable();
    t.string('bank_reference', 120).nullable(); // manual payouts: the bank's reference
    t.bigInteger('reviewed_by').unsigned().nullable().references('users.id');
    t.timestamp('reviewed_at').nullable();
    t.string('note', 255).nullable(); // reason shown to the customer on rejection or failure
    t.timestamp('paid_at').nullable();
    t.timestamps(true, true);
    t.index(['status', 'id']);
    t.index(['user_id', 'id']);
  });
  await knex.raw(
    `ALTER TABLE ledger_transactions MODIFY type ENUM(${BASE},'withdrawal','withdrawal_reversal') NOT NULL`,
  );

  await knex.schema.createTable('job_applications', (t) => {
    t.bigIncrements('id');
    t.uuid('public_id').notNullable().unique();
    t.integer('job_id').unsigned().notNullable().references('job_openings.id');
    t.string('full_name', 150).notNullable();
    t.string('email', 190).notNullable();
    t.string('phone', 20).notNullable();
    t.string('location', 120).nullable();
    t.string('link', 500).nullable(); // LinkedIn or portfolio
    t.text('cover_letter').nullable();
    t.bigInteger('cv_upload_id').unsigned().nullable().references('uploads.id');
    t.enu('status', ['new', 'reviewing', 'shortlisted', 'interview', 'rejected', 'hired'])
      .notNullable()
      .defaultTo('new');
    t.text('notes').nullable(); // staff only
    t.bigInteger('updated_by').unsigned().nullable().references('users.id');
    t.timestamps(true, true);
    t.index(['job_id', 'status']);
    t.index(['status', 'id']);
  });
  await knex.schema.alterTable('job_openings', (t) => {
    t.boolean('apply_on_site').notNullable().defaultTo(true);
  });
  // CVs are uploads without an account behind them.
  await knex.schema.alterTable('uploads', (t) => {
    t.bigInteger('owner_id').unsigned().nullable().alter();
  });
}

export async function down(knex) {
  // uploads.owner_id stays nullable: CV files may still exist and are not deleted here.
  if (await knex.schema.hasColumn('job_openings', 'apply_on_site'))
    await knex.schema.alterTable('job_openings', (t) => t.dropColumn('apply_on_site'));
  await knex.schema.dropTableIfExists('job_applications');
  // The ledger is append-only: once a withdrawal has been posted the type stays allowed.
  // (Later types, such as gift postings, also keep it: shrink only if every row fits.)
  const [{ n }] = await knex('ledger_transactions')
    .whereNotIn('type', BASE.replace(/'/g, '').split(','))
    .count({ n: '*' });
  if (Number(n) === 0)
    await knex.raw(`ALTER TABLE ledger_transactions MODIFY type ENUM(${BASE}) NOT NULL`);
  await knex.schema.dropTableIfExists('withdrawals');
}
