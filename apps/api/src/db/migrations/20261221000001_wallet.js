/**
 * Wallet & money. Double-entry ledger: every journal (`ledger_transactions`) has ≥ 2 entries
 * whose signed amounts sum to zero. An account's balance is the sum of its entries.
 * User wallets are accounts; system accounts (gateway clearing, fee income, adjustments …)
 * are their counterparties, so their balances are usually negative. All money is BIGINT kobo.
 * Ledger rows are append-only (enforced in code; DB triggers added where privileges allow).
 * @param {import('knex').Knex} knex
 */
export async function up(knex) {
  const ts = (t) => {
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.timestamp('updated_at')
      .notNullable()
      .defaultTo(knex.raw('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'));
  };

  await knex.schema.createTable('ledger_accounts', (t) => {
    t.bigIncrements('id');
    t.string('code', 64).notNullable().unique(); // wallet:<userId> | system:<name>
    t.enu('kind', ['user_wallet', 'system']).notNullable();
    t.string('name', 120).notNullable();
    t.string('currency', 3).notNullable().defaultTo('NGN');
    ts(t);
  });

  await knex.schema.createTable('wallets', (t) => {
    t.bigIncrements('id');
    t.bigInteger('user_id')
      .unsigned()
      .notNullable()
      .unique()
      .references('users.id')
      .onDelete('RESTRICT');
    t.bigInteger('account_id').unsigned().notNullable().unique().references('ledger_accounts.id');
    t.bigInteger('balance').notNullable().defaultTo(0); // cache of SUM(entries), kobo
    t.enu('status', ['active', 'frozen']).notNullable().defaultTo('active');
    ts(t);
  });

  await knex.schema.createTable('ledger_transactions', (t) => {
    t.bigIncrements('id');
    t.string('reference', 64).notNullable().unique();
    t.enu('type', [
      'funding',
      'purchase',
      'refund',
      'manual_credit',
      'manual_debit',
      'reversal',
      'bonus',
      'fee',
    ]).notNullable();
    t.string('description', 255).notNullable();
    t.string('source_type', 40).notNullable(); // wallet_funding, manual_adjustment, transaction…
    t.bigInteger('source_id').unsigned().notNullable();
    t.bigInteger('created_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.unique(['source_type', 'source_id', 'type']); // one posting per source event
    t.index(['type', 'created_at']);
  });

  await knex.schema.createTable('ledger_entries', (t) => {
    t.bigIncrements('id');
    t.bigInteger('ledger_transaction_id')
      .unsigned()
      .notNullable()
      .references('ledger_transactions.id');
    t.bigInteger('account_id').unsigned().notNullable().references('ledger_accounts.id');
    t.bigInteger('amount').notNullable(); // signed kobo
    t.bigInteger('balance_after').notNullable(); // running balance of the account
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['account_id', 'id']);
  });

  await knex.schema.createTable('wallet_fundings', (t) => {
    t.bigIncrements('id');
    t.string('reference', 64).notNullable().unique(); // ours, sent to the gateway
    t.bigInteger('user_id').unsigned().notNullable().references('users.id');
    t.bigInteger('wallet_id').unsigned().notNullable().references('wallets.id');
    t.enu('gateway', ['paystack']).notNullable().defaultTo('paystack');
    t.enu('channel', ['checkout', 'virtual_account']).notNullable().defaultTo('checkout');
    t.bigInteger('amount').notNullable(); // credited to the wallet
    t.bigInteger('fee').notNullable().defaultTo(0); // charged to the customer
    t.bigInteger('gross').notNullable(); // amount + fee (what the gateway collects)
    t.enu('status', ['initiated', 'pending', 'successful', 'failed', 'abandoned', 'review'])
      .notNullable()
      .defaultTo('initiated');
    t.string('gateway_reference', 100).nullable();
    t.string('authorization_url', 500).nullable();
    t.string('payment_method', 40).nullable(); // card, bank_transfer, ussd, dedicated_nuban…
    t.string('failure_reason', 255).nullable();
    t.string('idempotency_key', 80).nullable();
    t.text('meta').nullable(); // JSON (never card data)
    t.timestamp('paid_at').nullable();
    ts(t);
    t.unique(['user_id', 'idempotency_key']);
    t.index(['status', 'created_at']);
    t.index(['user_id', 'created_at']);
  });

  await knex.schema.createTable('virtual_accounts', (t) => {
    t.bigIncrements('id');
    t.bigInteger('user_id').unsigned().notNullable().references('users.id');
    t.enu('provider', ['paystack']).notNullable().defaultTo('paystack');
    t.string('customer_code', 60).nullable();
    t.string('provider_account_id', 60).nullable();
    t.string('account_number', 20).notNullable();
    t.string('account_name', 150).notNullable();
    t.string('bank_name', 100).notNullable();
    t.string('bank_slug', 60).nullable();
    t.enu('status', ['active', 'inactive']).notNullable().defaultTo('active');
    ts(t);
    t.unique(['provider', 'account_number']);
    t.index(['user_id', 'status']);
  });

  await knex.schema.createTable('payment_gateway_events', (t) => {
    t.bigIncrements('id');
    t.enu('gateway', ['paystack']).notNullable();
    t.string('event', 80).notNullable();
    t.string('dedupe_key', 64).nullable(); // sha256(raw body) for authentic deliveries — replay protection
    t.string('reference', 100).nullable();
    t.boolean('signature_valid').notNullable();
    t.text('payload').notNullable(); // JSON as received
    t.enu('status', ['received', 'processed', 'ignored', 'failed'])
      .notNullable()
      .defaultTo('received');
    t.string('error', 255).nullable();
    t.string('ip', 45).nullable();
    t.timestamp('processed_at').nullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.unique(['gateway', 'dedupe_key']);
    t.index(['reference']);
  });

  await knex.schema.createTable('manual_adjustments', (t) => {
    t.bigIncrements('id');
    t.bigInteger('user_id').unsigned().notNullable().references('users.id');
    t.enu('direction', ['credit', 'debit']).notNullable();
    t.bigInteger('amount').notNullable();
    t.string('reason', 255).notNullable();
    t.enu('status', ['pending', 'approved', 'rejected']).notNullable().defaultTo('pending');
    t.bigInteger('requested_by').unsigned().notNullable().references('users.id');
    t.bigInteger('decided_by').unsigned().nullable().references('users.id');
    t.string('decision_note', 255).nullable();
    t.timestamp('decided_at').nullable();
    t.bigInteger('ledger_transaction_id')
      .unsigned()
      .nullable()
      .references('ledger_transactions.id');
    ts(t);
    t.index(['status', 'created_at']);
  });

  await knex.schema.createTable('integrations', (t) => {
    t.increments('id');
    t.string('provider', 40).notNullable().unique(); // paystack, vtpass, termii, smtp, …
    t.boolean('is_enabled').notNullable().defaultTo(false);
    t.enu('mode', ['test', 'live']).notNullable().defaultTo('test');
    t.text('secret_config').nullable(); // AES-256-GCM encrypted JSON
    t.text('public_config').nullable(); // JSON, safe to show
    t.bigInteger('updated_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    ts(t);
  });

  await knex.schema.createTable('idempotency_keys', (t) => {
    t.bigIncrements('id');
    t.bigInteger('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.string('key', 80).notNullable();
    t.string('route', 80).notNullable();
    t.string('request_hash', 64).notNullable();
    t.integer('status_code').nullable();
    t.text('response').nullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.unique(['user_id', 'route', 'key']);
  });

  // Append-only ledger at the database level (skipped where the host forbids triggers,
  // e.g. shared MySQL with binary logging and no SUPER; the code never updates/deletes).
  for (const table of ['ledger_entries', 'ledger_transactions']) {
    for (const op of ['UPDATE', 'DELETE']) {
      try {
        await knex.raw(
          `CREATE TRIGGER ${table}_no_${op.toLowerCase()} BEFORE ${op} ON ${table} FOR EACH ROW
           SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '${table} is append-only'`,
        );
      } catch (err) {
        console.warn(
          `[migration] could not create ${op} trigger on ${table}: ${err.code || err.message}`,
        );
      }
    }
  }
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  for (const table of ['ledger_entries', 'ledger_transactions']) {
    for (const op of ['update', 'delete'])
      await knex.raw(`DROP TRIGGER IF EXISTS ${table}_no_${op}`);
  }
  for (const t of [
    'idempotency_keys',
    'integrations',
    'manual_adjustments',
    'payment_gateway_events',
    'virtual_accounts',
    'wallet_fundings',
    'ledger_entries',
    'ledger_transactions',
    'wallets',
    'ledger_accounts',
  ]) {
    await knex.schema.dropTableIfExists(t);
  }
}
