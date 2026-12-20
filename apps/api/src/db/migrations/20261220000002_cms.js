/**
 * Stage 2 CMS tables: landing/content blocks, pages, FAQs, contact messages.
 * Everything on the public site is data-driven from these (editable in admin CMS, Stage 7).
 * @param {import('knex').Knex} knex
 */
export async function up(knex) {
  await knex.schema.createTable('cms_blocks', (t) => {
    t.bigIncrements('id');
    t.string('key', 120).notNullable();
    t.string('locale', 10).notNullable().defaultTo('en');
    t.json('content').notNullable();
    t.boolean('is_published').notNullable().defaultTo(true);
    t.bigInteger('updated_by').unsigned();
    t.timestamps(true, true);
    t.unique(['key', 'locale']);
  });

  await knex.schema.createTable('cms_pages', (t) => {
    t.bigIncrements('id');
    t.string('slug', 120).notNullable();
    t.string('locale', 10).notNullable().defaultTo('en');
    t.string('title', 200).notNullable();
    t.json('body').notNullable(); // structured blocks: [{type:'h2'|'p'|'ul', text|items}]
    t.string('seo_title', 200);
    t.string('seo_description', 320);
    t.string('og_image', 500);
    t.boolean('is_published').notNullable().defaultTo(true);
    t.bigInteger('updated_by').unsigned();
    t.timestamps(true, true);
    t.unique(['slug', 'locale']);
  });

  await knex.schema.createTable('faqs', (t) => {
    t.bigIncrements('id');
    t.string('category', 80).notNullable().defaultTo('General');
    t.string('question', 300).notNullable();
    t.text('answer').notNullable();
    t.integer('sort').notNullable().defaultTo(0);
    t.boolean('is_published').notNullable().defaultTo(true);
    t.timestamps(true, true);
    t.index(['is_published', 'sort']);
  });

  await knex.schema.createTable('contact_messages', (t) => {
    t.bigIncrements('id');
    t.string('name', 120).notNullable();
    t.string('email', 190).notNullable();
    t.string('phone', 30);
    t.string('subject', 200).notNullable();
    t.text('message').notNullable();
    t.string('ip', 64);
    t.string('user_agent', 300);
    t.enu('status', ['new', 'read', 'replied', 'spam']).notNullable().defaultTo('new');
    t.timestamps(true, true);
    t.index(['status', 'created_at']);
  });
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.schema.dropTableIfExists('contact_messages');
  await knex.schema.dropTableIfExists('faqs');
  await knex.schema.dropTableIfExists('cms_pages');
  await knex.schema.dropTableIfExists('cms_blocks');
}
