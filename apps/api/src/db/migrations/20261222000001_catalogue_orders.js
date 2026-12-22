/**
 * Stage 5: service catalogue, pricing, orders (transactions), VTpass mirror + reconciliation,
 * and scheduled job bookkeeping. Money is BIGINT kobo; JSON is stored as TEXT (MariaDB-safe).
 * @param {import('knex').Knex} knex
 */
export async function up(knex) {
  await knex.schema.createTable('service_categories', (t) => {
    t.increments('id');
    t.string('slug', 60).notNullable().unique(); // VTpass identifier: airtime, data, electricity-bill…
    t.string('name', 100).notNullable();
    t.string('icon', 40).nullable();
    t.boolean('is_active').notNullable().defaultTo(true);
    t.integer('sort').notNullable().defaultTo(0);
    t.timestamps(true, true);
  });

  await knex.schema.createTable('services', (t) => {
    t.increments('id');
    t.integer('category_id').unsigned().notNullable().references('service_categories.id');
    t.enu('provider', ['vtpass', 'manual']).notNullable().defaultTo('vtpass');
    t.string('code', 80).notNullable().unique(); // VTpass serviceID
    t.string('name', 120).notNullable();
    t.string('short_name', 60).nullable(); // "MTN", "Ikeja Electric"
    t.string('image_url', 500).nullable(); // provider URL (source)
    t.string('image_path', 255).nullable(); // locally cached copy, served from /media
    t.enu('product_type', ['fix', 'flexible']).notNullable().defaultTo('flexible');
    t.bigInteger('min_amount').notNullable().defaultTo(0);
    t.bigInteger('max_amount').notNullable().defaultTo(0);
    t.string('provider_fee', 40).nullable(); // VTpass "convinience_fee" as published
    t.enu('verify', ['none', 'meter', 'smartcard', 'profile']).notNullable().defaultTo('none');
    t.boolean('is_active').notNullable().defaultTo(false);
    t.boolean('is_featured').notNullable().defaultTo(false);
    t.boolean('upstream_missing').notNullable().defaultTo(false); // gone from VTpass catalogue
    t.integer('sort').notNullable().defaultTo(0);
    t.text('meta').nullable();
    t.timestamp('synced_at').nullable();
    t.timestamps(true, true);
    t.index(['category_id', 'is_active', 'sort']);
  });

  await knex.schema.createTable('service_variations', (t) => {
    t.increments('id');
    t.integer('service_id').unsigned().notNullable().references('services.id').onDelete('CASCADE');
    t.string('code', 120).notNullable();
    t.string('name', 255).notNullable();
    t.bigInteger('cost_price').nullable(); // VTpass list price (kobo); null for open amounts
    t.bigInteger('price_override').nullable(); // admin-set selling price (wins over rules)
    t.boolean('fixed_price').notNullable().defaultTo(true);
    t.boolean('is_active').notNullable().defaultTo(true);
    t.boolean('upstream_missing').notNullable().defaultTo(false);
    t.integer('sort').notNullable().defaultTo(0);
    t.timestamps(true, true);
    t.unique(['service_id', 'code']);
  });

  await knex.schema.createTable('service_fields', (t) => {
    t.increments('id');
    t.integer('service_id').unsigned().notNullable().references('services.id').onDelete('CASCADE');
    t.string('key', 40).notNullable(); // beneficiary, phone, amount, variation, quantity, subscription_type
    t.string('label', 100).notNullable();
    t.string('type', 30).notNullable(); // phone|meter|smartcard|text|email|amount|variation|select|quantity
    t.boolean('required').notNullable().defaultTo(true);
    t.string('placeholder', 120).nullable();
    t.string('help', 255).nullable();
    t.text('options').nullable(); // JSON [{value,label}] for select
    t.text('validation').nullable(); // JSON {pattern,min,max,minLength,maxLength}
    t.integer('sort').notNullable().defaultTo(0);
    t.unique(['service_id', 'key']);
  });

  await knex.schema.alterTable('users', (t) => {
    t.enu('tier', ['customer', 'agent', 'reseller']).notNullable().defaultTo('customer');
  });

  await knex.schema.createTable('pricing_rules', (t) => {
    t.increments('id');
    t.string('name', 120).notNullable();
    // markup: added to fixed-price cost · discount: taken off the charge · fee: convenience fee
    t.enu('kind', ['markup', 'discount', 'fee']).notNullable();
    t.enu('scope', ['global', 'category', 'service', 'variation'])
      .notNullable()
      .defaultTo('global');
    t.integer('scope_id').unsigned().nullable();
    t.enu('tier', ['customer', 'agent', 'reseller']).nullable(); // null = every tier
    t.enu('value_type', ['percent', 'flat']).notNullable();
    t.bigInteger('value').notNullable(); // percent in basis points (150 = 1.5%), flat in kobo
    t.bigInteger('cap').nullable(); // kobo
    t.timestamp('starts_at').nullable();
    t.timestamp('ends_at').nullable();
    t.boolean('is_active').notNullable().defaultTo(true);
    t.bigInteger('created_by').unsigned().nullable();
    t.timestamps(true, true);
    t.index(['kind', 'scope', 'scope_id', 'is_active']);
  });

  await knex.schema.createTable('price_changes', (t) => {
    t.bigIncrements('id');
    t.integer('variation_id')
      .unsigned()
      .notNullable()
      .references('service_variations.id')
      .onDelete('CASCADE');
    t.bigInteger('old_cost').nullable();
    t.bigInteger('new_cost').nullable();
    t.enu('source', ['import', 'sync', 'webhook', 'admin']).notNullable();
    t.bigInteger('created_by').unsigned().nullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('transactions', (t) => {
    t.bigIncrements('id');
    t.string('reference', 40).notNullable().unique(); // shown to customers
    t.string('request_id', 40).notNullable().unique(); // VTpass request_id (reused on requery)
    t.bigInteger('user_id').unsigned().notNullable().references('users.id');
    t.integer('service_id').unsigned().notNullable().references('services.id');
    t.integer('variation_id').unsigned().nullable().references('service_variations.id');
    t.string('beneficiary', 80).notNullable();
    t.string('phone', 20).nullable();
    t.integer('quantity').notNullable().defaultTo(1);
    t.bigInteger('amount').notNullable(); // face value
    t.bigInteger('fee').notNullable().defaultTo(0);
    t.bigInteger('discount').notNullable().defaultTo(0);
    t.bigInteger('total').notNullable(); // debited from wallet
    t.bigInteger('cost').nullable(); // what VTpass charged us
    t.bigInteger('commission').nullable();
    t.bigInteger('profit').nullable();
    t.enu('status', ['initiated', 'pending', 'processing', 'successful', 'failed', 'reversed'])
      .notNullable()
      .defaultTo('initiated');
    t.string('provider_code', 10).nullable();
    t.string('provider_status', 30).nullable();
    t.string('provider_message', 255).nullable();
    t.string('provider_transaction_id', 60).nullable();
    t.text('provider_response').nullable(); // sanitised JSON (tokens removed)
    t.text('secrets_enc').nullable(); // AES-GCM JSON: token, pins, cards
    t.string('customer_name', 150).nullable();
    t.string('customer_address', 255).nullable();
    t.text('meta').nullable(); // subscription type, meter type, verify snapshot, units
    t.enu('channel', ['web', 'ios', 'android', 'api', 'admin']).notNullable().defaultTo('web');
    t.string('idempotency_key', 80).nullable();
    t.timestamp('provider_called_at').nullable();
    t.timestamp('next_requery_at').nullable();
    t.integer('requery_attempts').notNullable().defaultTo(0);
    t.boolean('needs_review').notNullable().defaultTo(false);
    t.timestamp('completed_at').nullable();
    t.timestamps(true, true);
    t.unique(['user_id', 'idempotency_key']);
    t.index(['user_id', 'created_at']);
    t.index(['status', 'next_requery_at']);
    t.index(['service_id', 'created_at']);
  });

  await knex.schema.createTable('transaction_events', (t) => {
    t.bigIncrements('id');
    t.bigInteger('transaction_id')
      .unsigned()
      .notNullable()
      .references('transactions.id')
      .onDelete('CASCADE');
    t.string('status', 20).notNullable();
    t.string('note', 255).nullable();
    t.bigInteger('actor_id').unsigned().nullable();
    t.timestamp('created_at', { precision: 3 }).notNullable().defaultTo(knex.fn.now(3));
    t.index(['transaction_id']);
  });

  await knex.schema.createTable('beneficiaries', (t) => {
    t.increments('id');
    t.bigInteger('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.integer('service_id').unsigned().notNullable().references('services.id').onDelete('CASCADE');
    t.string('beneficiary', 80).notNullable();
    t.string('nickname', 60).nullable();
    t.text('meta').nullable(); // { variation, customerName }
    t.timestamp('last_used_at').nullable();
    t.timestamps(true, true);
    t.unique(['user_id', 'service_id', 'beneficiary']);
  });

  await knex.schema.createTable('vtpass_import_runs', (t) => {
    t.increments('id');
    t.enu('kind', [
      'catalogue',
      'balance',
      'transactions_file',
      'transactions_requery',
      'transactions_api',
      'sync',
    ]).notNullable();
    t.enu('status', ['previewed', 'running', 'completed', 'failed', 'cancelled']).notNullable();
    t.string('file_name', 200).nullable();
    t.text('counts').nullable(); // JSON
    t.text('errors').nullable(); // JSON array (first 200)
    t.specificType('payload', 'LONGTEXT').nullable(); // diff / uploaded file until confirmed
    t.bigInteger('created_by').unsigned().nullable();
    t.timestamp('started_at').notNullable().defaultTo(knex.fn.now());
    t.timestamp('finished_at').nullable();
  });

  await knex.schema.createTable('vtpass_transactions', (t) => {
    t.bigIncrements('id');
    t.string('dedupe_key', 80).notNullable().unique(); // VTpass transactionId, else request_id
    t.string('request_id', 60).nullable();
    t.string('provider_transaction_id', 60).nullable();
    t.string('service_code', 80).nullable();
    t.string('product_name', 150).nullable();
    t.string('beneficiary', 80).nullable();
    t.bigInteger('amount').nullable();
    t.bigInteger('commission').nullable();
    t.bigInteger('total_charged').nullable();
    t.string('status', 30).nullable(); // normalised: successful|pending|failed|reversed
    t.string('raw_status', 60).nullable();
    t.timestamp('vtpass_date').nullable();
    t.text('raw').nullable();
    t.enu('source', ['api', 'file', 'requery', 'webhook']).notNullable();
    t.integer('import_run_id').unsigned().nullable();
    t.bigInteger('matched_transaction_id').unsigned().nullable();
    t.enu('match_type', ['request_id', 'heuristic', 'manual']).nullable();
    t.bigInteger('attached_user_id').unsigned().nullable();
    t.enu('resolution', ['resolved', 'refunded', 'attached']).nullable();
    t.string('resolution_note', 255).nullable();
    t.bigInteger('resolved_by').unsigned().nullable();
    t.timestamp('resolved_at').nullable();
    t.timestamp('imported_at').notNullable().defaultTo(knex.fn.now());
    t.timestamp('updated_at')
      .notNullable()
      .defaultTo(knex.raw('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'));
    t.index(['request_id']);
    t.index(['matched_transaction_id']);
    t.index(['vtpass_date']);
  });

  await knex.schema.createTable('reconciliation_items', (t) => {
    // Our transactions flagged as "on our platform but not on VTpass", with their resolution.
    t.bigIncrements('id');
    t.bigInteger('transaction_id').unsigned().notNullable().unique().references('transactions.id');
    t.enu('resolution', ['resolved', 'refunded']).nullable();
    t.string('note', 255).nullable();
    t.bigInteger('resolved_by').unsigned().nullable();
    t.timestamp('resolved_at').nullable();
    t.timestamps(true, true);
  });

  await knex.schema.createTable('vtpass_balance_snapshots', (t) => {
    t.bigIncrements('id');
    t.bigInteger('balance').notNullable();
    t.enu('source', ['job', 'manual', 'purchase', 'import']).notNullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['created_at']);
  });

  await knex.schema.createTable('job_runs', (t) => {
    t.bigIncrements('id');
    t.string('job', 60).notNullable();
    t.enu('trigger', ['schedule', 'cron', 'admin']).notNullable();
    t.enu('status', ['running', 'completed', 'failed']).notNullable();
    t.text('result').nullable();
    t.string('error', 255).nullable();
    t.timestamp('started_at', { precision: 3 }).notNullable().defaultTo(knex.fn.now(3));
    t.timestamp('finished_at', { precision: 3 }).nullable();
    t.index(['job', 'started_at']);
  });

  await knex.raw(
    "ALTER TABLE ledger_transactions MODIFY type ENUM('funding','purchase','refund','manual_credit','manual_debit','reversal','bonus','fee','settlement') NOT NULL",
  );
  await knex.raw(
    "ALTER TABLE payment_gateway_events MODIFY gateway ENUM('paystack','vtpass') NOT NULL",
  );
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  // Raw provider webhooks are deleted with the rest of the VTpass data. Ledger rows are
  // append-only, so the enum is only narrowed when no settlement journal exists.
  await knex('payment_gateway_events').where({ gateway: 'vtpass' }).del();
  await knex.raw("ALTER TABLE payment_gateway_events MODIFY gateway ENUM('paystack') NOT NULL");
  // Any row of a type this migration (or a later one) added keeps the wider enum.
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
    ])
    .count({ n: '*' });
  if (Number(n) === 0)
    await knex.raw(
      "ALTER TABLE ledger_transactions MODIFY type ENUM('funding','purchase','refund','manual_credit','manual_debit','reversal','bonus','fee') NOT NULL",
    );
  for (const t of [
    'job_runs',
    'vtpass_balance_snapshots',
    'reconciliation_items',
    'vtpass_transactions',
    'vtpass_import_runs',
    'beneficiaries',
    'transaction_events',
    'transactions',
    'price_changes',
    'pricing_rules',
  ])
    await knex.schema.dropTableIfExists(t);
  await knex.schema.alterTable('users', (t) => t.dropColumn('tier'));
  for (const t of ['service_fields', 'service_variations', 'services', 'service_categories'])
    await knex.schema.dropTableIfExists(t);
}
