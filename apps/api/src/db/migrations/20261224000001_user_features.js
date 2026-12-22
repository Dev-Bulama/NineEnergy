/**
 * Stage 6: user features. In-app notifications, KYC tiers, referrals, promo codes,
 * cashback, scheduled purchases and support tickets.
 * @param {import('knex').Knex} knex
 */
export async function up(knex) {
  const ts = (t) => {
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.timestamp('updated_at')
      .notNullable()
      .defaultTo(knex.raw('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'));
  };
  const user = (t, col = 'user_id') =>
    t.bigInteger(col).unsigned().notNullable().references('users.id').onDelete('CASCADE');

  // ── Notifications ──
  await knex.schema.createTable('notifications', (t) => {
    t.bigIncrements('id');
    user(t);
    t.string('category', 30).notNullable(); // transactions, wallet, security, promotions, support, system
    t.string('type', 50).notNullable(); // purchase_success, wallet_funded, …
    t.string('title', 150).notNullable();
    t.string('body', 500).notNullable();
    t.string('link', 255).nullable(); // in-app path, e.g. /app/transactions/TXN-…
    t.timestamp('read_at').nullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['user_id', 'read_at', 'id']);
    t.index(['user_id', 'id']);
  });

  // ── KYC ──
  await knex.schema.alterTable('users', (t) => {
    t.tinyint('kyc_tier').unsigned().notNullable().defaultTo(1);
  });
  await knex.schema.createTable('kyc_submissions', (t) => {
    t.bigIncrements('id');
    user(t);
    t.tinyint('tier').unsigned().notNullable(); // 2: BVN/NIN, 3: address + ID document
    t.enu('id_type', [
      'bvn',
      'nin',
      'passport',
      'drivers_licence',
      'voters_card',
      'nin_slip',
    ]).notNullable();
    t.text('id_number_enc').nullable(); // AES-256-GCM; never returned
    t.string('id_last4', 4).nullable();
    t.string('id_hash', 64).nullable(); // HMAC of the ID number: one ID, one account
    t.index(['id_hash']);
    t.string('provider', 30).nullable(); // mock, dojah, prembly, youverify, manual
    t.string('provider_reference', 100).nullable();
    t.enu('status', ['pending', 'verified', 'rejected', 'failed']).notNullable();
    t.string('message', 255).nullable(); // shown to the user
    t.string('matched_name', 160).nullable();
    t.date('date_of_birth').nullable();
    t.string('address', 255).nullable();
    t.string('city', 80).nullable();
    t.string('state', 80).nullable();
    t.text('documents').nullable(); // JSON [{ id, kind, name, mime, size }], private files
    t.bigInteger('reviewed_by').unsigned().nullable().references('users.id');
    t.string('review_note', 255).nullable();
    t.timestamp('reviewed_at').nullable();
    ts(t);
    t.index(['status', 'created_at']);
    t.index(['user_id', 'tier']);
  });

  // ── Private uploads (KYC documents, ticket attachments). Files live outside the web root
  // and are only served to their owner or to staff.
  await knex.schema.createTable('uploads', (t) => {
    t.bigIncrements('id');
    t.uuid('public_id').notNullable().unique();
    user(t, 'owner_id');
    t.string('purpose', 30).notNullable(); // kyc, ticket, avatar
    t.string('original_name', 190).notNullable();
    t.string('mime', 60).notNullable();
    t.integer('size').unsigned().notNullable();
    t.string('path', 255).notNullable(); // relative to UPLOADS_DIR
    t.string('sha256', 64).notNullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['owner_id', 'purpose']);
  });

  // ── Referrals ──
  await knex.schema.createTable('referral_rewards', (t) => {
    t.bigIncrements('id');
    user(t, 'referrer_id');
    t.bigInteger('referee_id')
      .unsigned()
      .notNullable()
      .unique() // one reward per referred customer
      .references('users.id')
      .onDelete('CASCADE');
    t.string('trigger', 30).notNullable(); // first_funding, first_purchase
    t.bigInteger('trigger_amount').notNullable();
    t.bigInteger('referrer_amount').notNullable().defaultTo(0);
    t.bigInteger('referee_amount').notNullable().defaultTo(0);
    t.enu('status', ['credited', 'skipped']).notNullable();
    t.string('note', 255).nullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['referrer_id', 'created_at']);
  });

  // ── Promo codes ──
  await knex.schema.createTable('promo_codes', (t) => {
    t.increments('id');
    t.string('code', 30).notNullable().unique(); // stored upper-case
    t.string('description', 255).nullable();
    t.enu('value_type', ['percent', 'flat']).notNullable();
    t.integer('value').unsigned().notNullable(); // basis points or kobo
    t.bigInteger('max_discount').nullable(); // kobo cap for percent codes
    t.bigInteger('min_amount').notNullable().defaultTo(0);
    t.integer('category_id').unsigned().nullable().references('service_categories.id');
    t.integer('service_id').unsigned().nullable().references('services.id');
    t.integer('usage_limit').unsigned().nullable(); // total redemptions
    t.integer('per_user_limit').unsigned().notNullable().defaultTo(1);
    t.boolean('first_purchase_only').notNullable().defaultTo(false);
    t.timestamp('starts_at').nullable();
    t.timestamp('ends_at').nullable();
    t.boolean('is_active').notNullable().defaultTo(true);
    t.bigInteger('created_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    ts(t);
  });
  await knex.schema.createTable('promo_redemptions', (t) => {
    t.bigIncrements('id');
    t.integer('promo_code_id').unsigned().notNullable().references('promo_codes.id');
    user(t);
    t.bigInteger('transaction_id').unsigned().notNullable().unique().references('transactions.id');
    t.bigInteger('discount').notNullable();
    t.enu('status', ['applied', 'released']).notNullable().defaultTo('applied'); // released on refund
    ts(t);
    t.index(['promo_code_id', 'status']);
    t.index(['user_id', 'promo_code_id']);
  });

  // ── Cashback ──
  await knex.schema.createTable('cashback_rules', (t) => {
    t.increments('id');
    t.string('name', 100).notNullable();
    t.integer('category_id').unsigned().nullable().references('service_categories.id');
    t.integer('service_id').unsigned().nullable().references('services.id');
    t.integer('percent_bp').unsigned().notNullable(); // basis points of the amount paid
    t.bigInteger('cap').nullable(); // kobo per purchase
    t.bigInteger('min_amount').notNullable().defaultTo(0);
    t.timestamp('starts_at').nullable();
    t.timestamp('ends_at').nullable();
    t.boolean('is_active').notNullable().defaultTo(true);
    ts(t);
  });

  await knex.schema.alterTable('transactions', (t) => {
    t.bigInteger('promo_discount').notNullable().defaultTo(0); // part of `discount`
    t.bigInteger('cashback').notNullable().defaultTo(0);
    t.bigInteger('scheduled_purchase_id').unsigned().nullable();
  });
  await knex.raw(
    "ALTER TABLE transactions MODIFY channel ENUM('web','ios','android','api','admin','schedule') NOT NULL DEFAULT 'web'",
  );
  await knex.raw(
    "ALTER TABLE ledger_transactions MODIFY type ENUM('funding','purchase','refund','manual_credit','manual_debit','reversal','bonus','fee','settlement','cashback','cashback_reversal','referral') NOT NULL",
  );

  // ── Scheduled & recurring purchases ──
  await knex.schema.createTable('scheduled_purchases', (t) => {
    t.bigIncrements('id');
    user(t);
    t.string('label', 80).nullable();
    t.integer('service_id').unsigned().notNullable().references('services.id');
    t.string('variation_code', 120).nullable();
    t.string('beneficiary', 80).notNullable();
    t.string('phone', 20).nullable();
    t.bigInteger('amount').nullable(); // open-amount services
    t.string('subscription_type', 10).nullable();
    t.enu('frequency', ['once', 'daily', 'weekly', 'monthly']).notNullable();
    t.tinyint('day_of_week').unsigned().nullable(); // 0 = Sunday
    t.tinyint('day_of_month').unsigned().nullable(); // 1–28
    t.string('time_of_day', 5).notNullable().defaultTo('09:00'); // Africa/Lagos
    t.timestamp('next_run_at').nullable();
    t.timestamp('reminded_for').nullable(); // the run we last sent a reminder for
    t.enu('status', ['active', 'paused', 'completed', 'cancelled'])
      .notNullable()
      .defaultTo('active');
    t.timestamp('last_run_at').nullable();
    t.string('last_result', 20).nullable(); // successful, failed, skipped_balance, error
    t.string('last_message', 255).nullable();
    t.bigInteger('last_transaction_id').unsigned().nullable();
    t.integer('run_count').unsigned().notNullable().defaultTo(0);
    t.boolean('locked').notNullable().defaultTo(false); // claimed by a runner
    ts(t);
    t.index(['status', 'next_run_at']);
    t.index(['user_id', 'status']);
  });

  // ── Support tickets ──
  await knex.schema.createTable('support_tickets', (t) => {
    t.bigIncrements('id');
    t.string('reference', 20).notNullable().unique(); // TKT-XXXXXX
    user(t);
    t.string('subject', 150).notNullable();
    t.enu('category', ['transaction', 'wallet', 'account', 'kyc', 'other']).notNullable();
    t.bigInteger('transaction_id').unsigned().nullable().references('transactions.id');
    t.enu('status', ['open', 'awaiting_customer', 'awaiting_support', 'resolved', 'closed'])
      .notNullable()
      .defaultTo('awaiting_support');
    t.enu('priority', ['low', 'normal', 'high']).notNullable().defaultTo('normal');
    t.bigInteger('assigned_to').unsigned().nullable().references('users.id');
    t.timestamp('last_message_at').notNullable().defaultTo(knex.fn.now());
    ts(t);
    t.index(['user_id', 'last_message_at']);
    t.index(['status', 'last_message_at']);
  });
  await knex.schema.createTable('ticket_messages', (t) => {
    t.bigIncrements('id');
    t.bigInteger('ticket_id')
      .unsigned()
      .notNullable()
      .references('support_tickets.id')
      .onDelete('CASCADE');
    t.bigInteger('author_id').unsigned().notNullable().references('users.id');
    t.boolean('from_staff').notNullable().defaultTo(false);
    t.text('body').notNullable();
    t.text('attachments').nullable(); // JSON [upload public ids]
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['ticket_id', 'id']);
  });

  await knex.schema.createTable('account_deletion_requests', (t) => {
    t.bigIncrements('id');
    user(t);
    t.string('reason', 500).nullable();
    t.enu('status', ['pending', 'cancelled', 'completed', 'rejected'])
      .notNullable()
      .defaultTo('pending');
    t.bigInteger('wallet_balance').notNullable().defaultTo(0); // at the time of the request
    t.bigInteger('handled_by').unsigned().nullable().references('users.id');
    t.timestamp('handled_at').nullable();
    ts(t);
    t.index(['status', 'created_at']);
  });
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  for (const t of [
    'account_deletion_requests',
    'ticket_messages',
    'support_tickets',
    'scheduled_purchases',
    'cashback_rules',
    'promo_redemptions',
    'promo_codes',
    'referral_rewards',
    'uploads',
    'kyc_submissions',
    'notifications',
  ]) {
    await knex.schema.dropTableIfExists(t);
  }
  await knex.schema.alterTable('transactions', (t) => {
    t.dropColumn('promo_discount');
    t.dropColumn('cashback');
    t.dropColumn('scheduled_purchase_id');
  });
  await knex('transactions').where({ channel: 'schedule' }).update({ channel: 'api' });
  await knex.raw(
    "ALTER TABLE transactions MODIFY channel ENUM('web','ios','android','api','admin') NOT NULL DEFAULT 'web'",
  );
  // Any row of a type this migration added (or a later one did) keeps the wider enum.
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
    ])
    .count({ n: '*' });
  if (Number(n) === 0)
    await knex.raw(
      "ALTER TABLE ledger_transactions MODIFY type ENUM('funding','purchase','refund','manual_credit','manual_debit','reversal','bonus','fee','settlement') NOT NULL",
    );
  await knex.schema.alterTable('users', (t) => t.dropColumn('kyc_tier'));
}
