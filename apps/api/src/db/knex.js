import knexFactory from 'knex';
import config from '../../knexfile.js';

/** Shared Knex instance. Create others with `createDb()` (tests). */
export function createDb(overrides = {}) {
  return knexFactory({ ...config, ...overrides });
}

export const db = createDb();
