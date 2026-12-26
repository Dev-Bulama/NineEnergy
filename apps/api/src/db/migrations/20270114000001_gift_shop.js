/**
 * Gift shop: customers earn 1 gift point per successful purchase and spend points on gifts
 * (airtime, data or physical products such as power banks). Every claim is approved by staff;
 * airtime and data gifts are then bought through VTpass, paid for from the promotions account.
 */
const LEDGER =
  "'funding','purchase','refund','manual_credit','manual_debit','reversal','bonus','fee','settlement','cashback','cashback_reversal','referral','loyalty','withdrawal','withdrawal_reversal'";
const CHANNELS = "'web','ios','android','api','admin','schedule','bulk'";
const GIFT_LINK = { label: 'Gift shop', href: '/app/gift-shop' };
const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);

/** The footer's Company column: add (or remove) the Gift shop link after Marketers. */
async function footerLink(knex, add) {
  const footer = await knex('cms_blocks').where({ key: 'footer.links', locale: 'en' }).first();
  const content = footer && parse(footer.content);
  const company = content?.columns?.find((c) => c.title === 'Company');
  if (!company) return;
  const has = company.links.some((l) => l.href === GIFT_LINK.href);
  if (add === has) return;
  if (add) {
    const at = company.links.findIndex((l) => l.href === '/marketers');
    company.links.splice(at < 0 ? company.links.length : at + 1, 0, GIFT_LINK);
  } else company.links = company.links.filter((l) => l.href !== GIFT_LINK.href);
  await knex('cms_blocks')
    .where({ id: footer.id })
    .update({ content: JSON.stringify(content) });
}

export async function up(knex) {
  await knex.schema.createTable('gift_items', (t) => {
    t.bigIncrements('id');
    t.uuid('public_id').notNullable().unique();
    t.string('name', 120).notNullable();
    t.string('description', 500).nullable();
    t.enu('kind', ['airtime', 'data', 'physical']).notNullable();
    t.integer('points').unsigned().notNullable();
    t.string('image_path', 255).nullable();
    // Airtime and data: what VTpass delivers. Airtime uses amount (kobo); data a plan.
    t.string('service_code', 60).nullable();
    t.string('variation_code', 120).nullable();
    t.bigInteger('amount').nullable();
    t.integer('stock').nullable(); // physical; null = no limit
    t.boolean('is_active').notNullable().defaultTo(true);
    t.integer('sort').notNullable().defaultTo(0);
    t.timestamps(true, true);
  });
  await knex.schema.createTable('gift_redemptions', (t) => {
    t.bigIncrements('id');
    t.string('reference', 40).notNullable().unique();
    t.bigInteger('user_id').unsigned().notNullable().references('users.id');
    t.bigInteger('gift_item_id').unsigned().notNullable().references('gift_items.id');
    t.string('item_name', 120).notNullable();
    t.enu('kind', ['airtime', 'data', 'physical']).notNullable();
    t.integer('points').unsigned().notNullable();
    t.string('phone', 20).notNullable();
    t.string('recipient_name', 120).nullable();
    t.string('address', 500).nullable();
    t.string('state', 60).nullable();
    t.enu('status', ['pending', 'processing', 'shipped', 'delivered', 'rejected', 'failed'])
      .notNullable()
      .defaultTo('pending');
    t.bigInteger('transaction_id').unsigned().nullable().references('transactions.id');
    t.string('note', 500).nullable();
    t.bigInteger('reviewed_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.timestamp('reviewed_at').nullable();
    t.timestamps(true, true);
    t.index(['status', 'created_at']);
    t.index(['user_id', 'created_at']);
  });
  await knex.schema.createTable('gift_points', (t) => {
    t.bigIncrements('id');
    t.bigInteger('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.integer('points').notNullable(); // +1 per purchase, −cost per claim, + back if refused
    t.enu('reason', ['purchase', 'purchase_reversed', 'redeem', 'refund', 'adjust']).notNullable();
    t.string('source_type', 30).notNullable(); // transaction | redemption
    t.bigInteger('source_id').unsigned().notNullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.unique(['source_type', 'source_id', 'reason']);
    t.index(['user_id']);
  });
  await knex.raw(
    `ALTER TABLE ledger_transactions MODIFY type ENUM(${LEDGER},'gift','gift_reversal') NOT NULL`,
  );
  await knex.raw(
    `ALTER TABLE transactions MODIFY channel ENUM(${CHANNELS},'gift') NOT NULL DEFAULT 'web'`,
  );
  await footerLink(knex, true);
}

export async function down(knex) {
  await footerLink(knex, false);
  // Ledger rows are append-only: only drop the new types if nothing used them.
  const used = await knex('ledger_transactions')
    .whereIn('type', ['gift', 'gift_reversal'])
    .first('id');
  if (!used) await knex.raw(`ALTER TABLE ledger_transactions MODIFY type ENUM(${LEDGER}) NOT NULL`);
  // Gift purchases were placed by staff: they read as admin orders once the channel is gone.
  await knex('transactions').where({ channel: 'gift' }).update({ channel: 'admin' });
  await knex.raw(
    `ALTER TABLE transactions MODIFY channel ENUM(${CHANNELS}) NOT NULL DEFAULT 'web'`,
  );
  await knex.schema.dropTableIfExists('gift_points');
  await knex.schema.dropTableIfExists('gift_redemptions');
  await knex.schema.dropTableIfExists('gift_items');
}
