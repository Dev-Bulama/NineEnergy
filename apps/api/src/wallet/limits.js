import { getSetting } from '../services/settings.js';

/** The one spending limit every customer has (Admin › Settings › Limits). Kobo. */
export async function customerLimits(db) {
  const v = (await getSetting(db, 'spend.limits')) || {};
  return { dailyLimit: v.dailyLimit ?? null, maxBalance: v.maxBalance ?? null };
}
