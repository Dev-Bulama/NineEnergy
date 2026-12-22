/**
 * Stage 11a: reseller API.
 * - tier_requests: a customer asks to become an agent or reseller; staff approve or decline.
 * - api_keys: secret keys for the reseller API. Only an HMAC of the key is stored; the
 *   key itself is shown once. Scoped (read / purchase) with an optional IP allow-list.
 * - webhook_endpoints / webhook_deliveries: signed transaction-status callbacks with retries.
 * - transactions.client_reference: the reseller's own reference (unique per user).
 */
export async function up(knex) {
  await knex.schema.createTable('tier_requests', (t) => {
    t.bigIncrements('id');
    t.bigInteger('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.enu('tier', ['agent', 'reseller']).notNullable();
    t.string('business_name', 120).notNullable();
    t.string('monthly_volume', 40).nullable();
    t.string('use_case', 500).nullable();
    t.enu('status', ['pending', 'approved', 'rejected', 'cancelled'])
      .notNullable()
      .defaultTo('pending');
    t.bigInteger('reviewed_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.string('review_note', 300).nullable();
    t.timestamp('reviewed_at').nullable();
    t.timestamps(true, true);
    t.index(['status', 'created_at']);
    t.index(['user_id', 'status']);
  });

  await knex.schema.createTable('api_keys', (t) => {
    t.bigIncrements('id');
    t.bigInteger('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.string('name', 60).notNullable();
    t.string('key_id', 16).notNullable().unique(); // public part, also the lookup key
    t.string('secret_hash', 64).notNullable();
    t.string('last4', 4).notNullable();
    t.json('scopes').notNullable();
    t.json('ip_allowlist').nullable();
    t.timestamp('last_used_at').nullable();
    t.string('last_used_ip', 45).nullable();
    t.timestamp('revoked_at').nullable();
    t.bigInteger('revoked_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['user_id', 'revoked_at']);
  });

  await knex.schema.createTable('webhook_endpoints', (t) => {
    t.bigIncrements('id');
    t.bigInteger('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.string('url', 500).notNullable();
    t.text('secret_enc').notNullable(); // AES-256-GCM; needed to sign each delivery
    t.json('events').notNullable();
    t.boolean('is_active').notNullable().defaultTo(true);
    t.integer('consecutive_failures').unsigned().notNullable().defaultTo(0);
    t.timestamp('disabled_at').nullable();
    t.timestamps(true, true);
    t.unique(['user_id']); // one endpoint per account
  });

  await knex.schema.createTable('webhook_deliveries', (t) => {
    t.bigIncrements('id');
    t.bigInteger('endpoint_id')
      .unsigned()
      .notNullable()
      .references('webhook_endpoints.id')
      .onDelete('CASCADE');
    t.string('event_id', 40).notNullable().unique();
    t.string('event', 40).notNullable();
    t.bigInteger('transaction_id').unsigned().nullable();
    t.json('payload').notNullable();
    t.enu('status', ['pending', 'delivered', 'failed']).notNullable().defaultTo('pending');
    t.integer('attempts').unsigned().notNullable().defaultTo(0);
    t.timestamp('next_attempt_at').nullable();
    t.integer('last_status_code').nullable();
    t.string('last_error', 300).nullable();
    t.timestamp('delivered_at').nullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['status', 'next_attempt_at']);
    t.index(['endpoint_id', 'id']);
  });

  await knex.schema.alterTable('transactions', (t) => {
    t.string('client_reference', 64).nullable();
    t.unique(['user_id', 'client_reference']);
  });
}

export async function down(knex) {
  await knex.schema.alterTable('transactions', (t) => {
    t.dropUnique(['user_id', 'client_reference']);
    t.dropColumn('client_reference');
  });
  await knex.schema.dropTable('webhook_deliveries');
  await knex.schema.dropTable('webhook_endpoints');
  await knex.schema.dropTable('api_keys');
  await knex.schema.dropTable('tier_requests');
}
