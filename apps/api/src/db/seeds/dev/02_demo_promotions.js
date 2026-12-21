import { env } from '../../../config/env.js';

/**
 * Demo promo code and cashback rule for local development ONLY (never production).
 * WELCOME10: 10% off up to ₦200 on orders of ₦500+, once per customer.
 * @param {import('knex').Knex} knex
 */
export async function seed(knex) {
  // Not in tests either: balances there must stay exact.
  if (env.isProd || env.isTest) return;
  await knex('promo_codes')
    .insert({
      code: 'WELCOME10',
      description: '10% off your order, up to ₦200 (demo)',
      value_type: 'percent',
      value: 1000,
      max_discount: 20_000,
      min_amount: 50_000,
      per_user_limit: 1,
    })
    .onConflict('code')
    .ignore();
  if (!(await knex('cashback_rules').where({ name: 'Demo: 1% on everything' }).first('id')))
    await knex('cashback_rules').insert({
      name: 'Demo: 1% on everything',
      percent_bp: 100,
      cap: 10_000,
      min_amount: 0,
    });
}
