/**
 * Push notifications to the mobile apps. Tokens live on user_devices.push_token (one per
 * install); pushes go only to devices that still have a signed-in session. Each push is
 * written to message_log like emails and texts.
 */
export async function up(knex) {
  await knex.schema.alterTable('user_devices', (t) => {
    t.timestamp('push_token_at').nullable();
    t.index(['push_token'], 'user_devices_push_token_idx');
  });
  await knex.raw("ALTER TABLE message_log MODIFY channel ENUM('email','sms','push') NOT NULL");
}

export async function down(knex) {
  await knex('message_log').where({ channel: 'push' }).del();
  await knex.raw("ALTER TABLE message_log MODIFY channel ENUM('email','sms') NOT NULL");
  await knex.schema.alterTable('user_devices', (t) => {
    t.dropIndex(['push_token'], 'user_devices_push_token_idx');
    t.dropColumn('push_token_at');
  });
}
