import { env } from '../../../config/env.js';
import { seedDemoActivity } from '../../demo/activity.js';

/** Demo customers and order history for the admin dashboard (development only). */
export async function seed(knex) {
  if (env.isProd || env.isTest) return;
  if (await knex('transactions').where('reference', 'like', 'DEMO%').first('id')) return;
  await seedDemoActivity(knex);
}
