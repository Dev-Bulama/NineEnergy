/**
 * Identity & access: users, sessions (rotating refresh tokens), verification codes, devices,
 * login history, RBAC, transaction PINs and audit logs.
 * @param {import('knex').Knex} knex
 */
export async function up(knex) {
  const ts = (t) => {
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.timestamp('updated_at')
      .notNullable()
      .defaultTo(knex.raw('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'));
  };

  await knex.schema.createTable('users', (t) => {
    t.bigIncrements('id');
    t.uuid('public_id').notNullable().unique();
    t.string('first_name', 80).notNullable();
    t.string('last_name', 80).notNullable();
    t.string('email', 190).notNullable().unique();
    t.string('phone', 20).notNullable().unique(); // E.164, e.g. +2348012345678
    t.string('password_hash', 255).notNullable();
    t.enu('status', ['active', 'suspended', 'deleted']).notNullable().defaultTo('active');
    t.timestamp('email_verified_at').nullable();
    t.timestamp('phone_verified_at').nullable();
    t.string('referral_code', 16).notNullable().unique();
    t.bigInteger('referred_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.enu('two_factor_method', ['none', 'totp', 'sms']).notNullable().defaultTo('none');
    t.text('totp_secret_enc').nullable(); // AES-256-GCM
    t.text('recovery_codes').nullable(); // JSON array of sha256 hashes
    t.bigInteger('totp_last_step').nullable(); // replay guard: a TOTP code works once
    t.integer('failed_login_count').notNullable().defaultTo(0);
    t.timestamp('locked_until').nullable();
    t.integer('token_version').notNullable().defaultTo(0); // bump to kill every access token
    t.timestamp('terms_accepted_at').nullable();
    t.timestamp('last_login_at').nullable();
    t.timestamp('deletion_requested_at').nullable();
    ts(t);
    t.index(['status']);
  });

  await knex.schema.createTable('user_profiles', (t) => {
    t.bigInteger('user_id').unsigned().primary().references('users.id').onDelete('CASCADE');
    t.string('avatar_url', 500).nullable();
    t.date('date_of_birth').nullable();
    t.string('address', 255).nullable();
    t.string('city', 80).nullable();
    t.string('state', 80).nullable();
    t.string('locale', 10).notNullable().defaultTo('en');
    t.text('preferences').nullable(); // JSON
    ts(t);
  });

  await knex.schema.createTable('roles', (t) => {
    t.increments('id');
    t.string('name', 50).notNullable().unique();
    t.string('label', 100).notNullable();
    t.string('description', 255).nullable();
    t.boolean('is_system').notNullable().defaultTo(false);
    t.boolean('is_staff').notNullable().defaultTo(false); // can sign in to /admin
    ts(t);
  });

  await knex.schema.createTable('permissions', (t) => {
    t.increments('id');
    t.string('key', 80).notNullable().unique();
    t.string('label', 150).notNullable();
    t.string('group', 50).notNullable();
    ts(t);
  });

  await knex.schema.createTable('role_permissions', (t) => {
    t.integer('role_id').unsigned().notNullable().references('roles.id').onDelete('CASCADE');
    t.integer('permission_id')
      .unsigned()
      .notNullable()
      .references('permissions.id')
      .onDelete('CASCADE');
    t.primary(['role_id', 'permission_id']);
  });

  await knex.schema.createTable('user_roles', (t) => {
    t.bigInteger('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.integer('role_id').unsigned().notNullable().references('roles.id').onDelete('CASCADE');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.primary(['user_id', 'role_id']);
  });

  await knex.schema.createTable('user_devices', (t) => {
    t.bigIncrements('id');
    t.bigInteger('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.string('device_id', 64).notNullable(); // random id chosen by the client / server
    t.enu('platform', ['web', 'ios', 'android']).notNullable();
    t.string('name', 120).nullable();
    t.string('push_token', 255).nullable();
    t.string('trust_token_hash', 64).nullable(); // "remember this device" (skip 2FA)
    t.timestamp('trusted_until').nullable();
    t.timestamp('last_seen_at').nullable();
    ts(t);
    t.unique(['user_id', 'device_id']);
  });

  await knex.schema.createTable('refresh_tokens', (t) => {
    t.bigIncrements('id');
    t.bigInteger('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.string('session_id', 36).notNullable(); // token family: one per sign-in
    t.string('token_hash', 64).notNullable().unique(); // sha256(token)
    t.enu('platform', ['web', 'ios', 'android']).notNullable().defaultTo('web');
    t.string('device_id', 64).nullable();
    t.string('user_agent', 255).nullable();
    t.string('ip', 45).nullable();
    t.boolean('persistent').notNullable().defaultTo(true); // "remember me"
    t.timestamp('expires_at').notNullable();
    t.timestamp('revoked_at').nullable();
    t.string('revoked_reason', 40).nullable();
    t.bigInteger('replaced_by').unsigned().nullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.timestamp('last_used_at').nullable();
    t.index(['user_id', 'revoked_at']);
    t.index(['session_id']);
  });

  await knex.schema.createTable('verification_codes', (t) => {
    // One table for email verification, phone OTP, 2FA SMS codes, PIN reset and password reset.
    t.bigIncrements('id');
    t.bigInteger('user_id').unsigned().nullable().references('users.id').onDelete('CASCADE');
    t.enu('channel', ['email', 'sms']).notNullable();
    t.string('destination', 190).notNullable();
    t.enu('purpose', [
      'verify_email',
      'verify_phone',
      'login_2fa',
      'mfa_setup',
      'pin_reset',
      'password_reset',
    ]).notNullable();
    t.string('code_hash', 64).notNullable(); // HMAC-SHA256(code)
    t.integer('attempts').notNullable().defaultTo(0);
    t.timestamp('expires_at').notNullable();
    t.timestamp('consumed_at').nullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['user_id', 'purpose', 'consumed_at']);
    t.index(['code_hash']);
  });

  await knex.schema.createTable('login_history', (t) => {
    t.bigIncrements('id');
    t.bigInteger('user_id').unsigned().nullable().references('users.id').onDelete('CASCADE');
    t.string('identifier', 190).nullable(); // what was typed (email/phone), for failed attempts
    t.boolean('success').notNullable();
    t.string('reason', 40).nullable(); // bad_password, locked, 2fa_failed, ...
    t.string('ip', 45).nullable();
    t.string('user_agent', 255).nullable();
    t.enu('platform', ['web', 'ios', 'android']).notNullable().defaultTo('web');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['user_id', 'created_at']);
    t.index(['ip', 'created_at']);
  });

  await knex.schema.createTable('transaction_pins', (t) => {
    t.bigInteger('user_id').unsigned().primary().references('users.id').onDelete('CASCADE');
    t.string('pin_hash', 255).notNullable();
    t.integer('failed_attempts').notNullable().defaultTo(0);
    t.timestamp('locked_until').nullable();
    ts(t);
  });

  await knex.schema.createTable('audit_logs', (t) => {
    t.bigIncrements('id');
    t.bigInteger('actor_id').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.string('action', 80).notNullable(); // e.g. auth.login, user.suspend, role.assign
    t.string('entity_type', 50).nullable();
    t.string('entity_id', 64).nullable();
    t.text('before').nullable(); // JSON
    t.text('after').nullable(); // JSON
    t.string('ip', 45).nullable();
    t.string('user_agent', 255).nullable();
    t.string('request_id', 64).nullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['actor_id', 'created_at']);
    t.index(['entity_type', 'entity_id']);
    t.index(['action', 'created_at']);
  });
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  for (const t of [
    'audit_logs',
    'transaction_pins',
    'login_history',
    'verification_codes',
    'refresh_tokens',
    'user_devices',
    'user_roles',
    'role_permissions',
    'permissions',
    'roles',
    'user_profiles',
    'users',
  ]) {
    await knex.schema.dropTableIfExists(t);
  }
}
