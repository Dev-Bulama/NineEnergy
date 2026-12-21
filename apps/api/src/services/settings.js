import { parseJson } from '../lib/json.js';
import { DEFAULT_SETTINGS } from '../content/defaults.js';
import { env } from '../config/env.js';
import { invalidateContentCache } from './content.js';

const DEFAULTS = Object.fromEntries(DEFAULT_SETTINGS.map((s) => [s.key, s.value]));
const PUBLIC = new Set(DEFAULT_SETTINGS.filter((s) => s.is_public).map((s) => s.key));
const TTL = env.isTest ? 0 : 15_000;
const cache = new Map();

/** Read one setting (any visibility), falling back to the shipped default. */
export async function getSetting(db, key) {
  const hit = cache.get(key);
  if (hit && hit.exp > Date.now()) return hit.value;
  const row = await db('settings').where({ key }).first('value');
  const value = row ? parseJson(row.value, DEFAULTS[key]) : DEFAULTS[key];
  cache.set(key, { value, exp: Date.now() + TTL });
  return value;
}

export async function setSetting(db, key, value) {
  await db('settings')
    .insert({ key, value: JSON.stringify(value), is_public: PUBLIC.has(key) })
    .onConflict('key')
    .merge(['value']);
  cache.delete(key);
  invalidateContentCache();
}
