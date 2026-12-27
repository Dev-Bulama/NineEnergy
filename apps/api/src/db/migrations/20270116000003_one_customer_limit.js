/**
 * No more verification tiers: every customer gets one limit, taken from the old top tier
 * (₦5,000,000 of purchases a day, no balance cap by default). Old tier data is kept, unused.
 */
export async function up(knex) {
  if (await knex('settings').where({ key: 'spend.limits' }).first('key')) return;
  const row = await knex('settings').where({ key: 'kyc.tiers' }).first('value');
  const tiers = row ? (typeof row.value === 'string' ? JSON.parse(row.value) : row.value) : null;
  const top = tiers?.['3'] || tiers?.[3];
  await knex('settings').insert({
    key: 'spend.limits',
    value: JSON.stringify({
      dailyLimit: top?.dailyLimit ?? 500000000,
      maxBalance: top?.maxBalance ?? null,
    }),
    is_public: false,
  });
}

export async function down(knex) {
  await knex('settings').where({ key: 'spend.limits' }).del();
}
