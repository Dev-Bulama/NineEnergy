/**
 * Stage 8: the content engine. One `banners` table serves pop-up flyers, hero slides,
 * inline ads, the marquee and announcement bars on the web and in the mobile app.
 * `banner_events` records impressions, clicks and dismissals for analytics and frequency caps.
 * @param {import('knex').Knex} knex
 */
export async function up(knex) {
  await knex.schema.createTable('banners', (t) => {
    t.increments('id');
    t.uuid('public_id').notNullable().unique();
    t.enu('type', ['popup', 'hero', 'inline', 'marquee', 'announcement']).notNullable();
    t.string('name', 100).notNullable(); // staff-facing
    // Where it shows. hero: landing | dashboard. inline: a named slot. Others: 'home'.
    t.string('placement', 40).notNullable();
    t.string('title', 120).nullable();
    t.string('body', 600).nullable();
    t.string('cta_text', 40).nullable();
    t.string('cta_link', 255).nullable(); // /internal/route, service:<slug> or https://…
    t.string('image', 120).nullable(); // media key, e.g. banners/<uuid>
    t.smallint('image_width').unsigned().nullable();
    t.smallint('image_height').unsigned().nullable();
    t.string('image_alt', 160).nullable();
    t.json('platforms').notNullable(); // ['web','ios','android']
    t.json('audience').notNullable(); // { kind, days?, tiers?, userIds? }
    t.json('frequency').notNullable(); // { kind: once|daily|session|hours|always, hours? }
    t.json('style').nullable(); // marquee speed/colours, announcement tone
    t.boolean('dismissible').notNullable().defaultTo(true);
    t.boolean('allow_never_again').notNullable().defaultTo(false);
    t.integer('priority').notNullable().defaultTo(0);
    t.timestamp('starts_at').nullable();
    t.timestamp('ends_at').nullable();
    t.enu('status', ['draft', 'published', 'archived']).notNullable().defaultTo('draft');
    t.bigInteger('created_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.bigInteger('updated_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.timestamp('updated_at')
      .notNullable()
      .defaultTo(knex.raw('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'));
    t.index(['status', 'type', 'starts_at']);
  });

  await knex.schema.createTable('banner_events', (t) => {
    t.bigIncrements('id');
    t.integer('banner_id').unsigned().notNullable().references('banners.id').onDelete('CASCADE');
    t.bigInteger('user_id').unsigned().nullable().references('users.id').onDelete('SET NULL');
    // Anonymous visitors (public pages) send a random id kept in the browser.
    t.string('visitor_id', 40).nullable();
    t.enu('platform', ['web', 'ios', 'android']).notNullable();
    t.enu('type', ['impression', 'click', 'dismiss', 'never']).notNullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['banner_id', 'type', 'created_at']);
    t.index(['user_id', 'banner_id', 'type']);
  });
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.schema.dropTableIfExists('banner_events');
  await knex.schema.dropTableIfExists('banners');
}
