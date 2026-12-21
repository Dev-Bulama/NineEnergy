import { HttpError } from '../lib/errors.js';
import { DEFAULT_BLOCKS } from './defaults.js';

/**
 * Admin › Content › Site text. Blocks are edited as data, never as HTML: an edit must keep the
 * shape of the shipped default for that block (same keys and types; lists may grow or shrink),
 * and links and image paths are checked, so the public pages always render.
 */

// Templates for lists that ship empty, so new items have a known shape.
const ITEM_TEMPLATES = {
  'landing.testimonials.items': { name: '', location: '', quote: '' },
};

const MAX_LIST = 60;
const bad = (path, message) =>
  new HttpError(422, 'VALIDATION_ERROR', message, { fields: { [path]: message } });

export const isSafeHref = (v) =>
  v === '' ||
  /^\/(?!\/)[\w\-./?=&%#]*$/.test(v) ||
  /^#[\w-]{1,60}$/.test(v) ||
  /^https:\/\/[^\s"'<>]+$/.test(v) ||
  /^(mailto|tel):[^\s"'<>]{3,120}$/.test(v);
const isImagePath = (v) => /^\/(img|media)\/[\w\-./]{1,200}$/.test(v) && !v.includes('..');

function checkString(key, path, v) {
  if (typeof v !== 'string') throw bad(path, 'Enter text.');
  if (v.length > 1200) throw bad(path, 'Keep this under 1,200 characters.');
  if (key === 'href' && !isSafeHref(v))
    throw bad(path, 'Use a site path (/signup), #section, https://…, mailto: or tel: link.');
  if ((key === 'src' || key === 'fallback') && !isImagePath(v))
    throw bad(path, 'Use an image path under /img/ or /media/.');
  if (key === 'icon' && !/^[a-z0-9-]{1,40}$/.test(v)) throw bad(path, 'Pick a valid icon name.');
  if (key === 'style' && !['A', 'B'].includes(v)) throw bad(path, 'Style is A or B.');
  if (key === 'slug' && !/^[a-z0-9-]{0,60}$/.test(v))
    throw bad(path, 'Use lowercase letters, numbers and dashes.');
}

/** The union of keys across a list's default items; keys every item has are required. */
function itemTemplate(def, path) {
  const sample = def.length ? def : ITEM_TEMPLATES[path] ? [ITEM_TEMPLATES[path]] : [];
  if (!sample.length) return null;
  if (sample.every((x) => typeof x !== 'object' || x === null)) return { scalar: sample[0] };
  const keys = new Map();
  for (const item of sample)
    for (const [k, v] of Object.entries(item)) if (!keys.has(k)) keys.set(k, v);
  const required = new Set(
    [...keys.keys()].filter((k) => sample.every((item) => Object.hasOwn(item, k))),
  );
  return { object: Object.fromEntries(keys), required };
}

/** Throws a 422 naming the first field that doesn't match the default's shape. */
export function checkShape(def, val, path, key = path.split('.').pop()) {
  if (typeof def === 'string') return checkString(key, path, val);
  if (typeof def === 'number') {
    if (typeof val !== 'number' || !Number.isFinite(val)) throw bad(path, 'Enter a number.');
    return undefined;
  }
  if (typeof def === 'boolean') {
    if (typeof val !== 'boolean') throw bad(path, 'Choose yes or no.');
    return undefined;
  }
  if (Array.isArray(def)) {
    if (!Array.isArray(val)) throw bad(path, 'Expected a list.');
    if (val.length > MAX_LIST) throw bad(path, `Up to ${MAX_LIST} items.`);
    const t = itemTemplate(def, path);
    if (!t) {
      if (val.length) throw bad(path, 'This list must stay empty.');
      return undefined;
    }
    val.forEach((item, i) => {
      const p = `${path}.${i}`;
      if (t.scalar !== undefined) return checkShape(t.scalar, item, p, key);
      if (typeof item !== 'object' || item === null || Array.isArray(item))
        throw bad(p, 'Expected an item.');
      for (const k of Object.keys(item))
        if (!Object.hasOwn(t.object, k)) throw bad(`${p}.${k}`, `“${k}” isn’t a field here.`);
      for (const k of t.required)
        if (!Object.hasOwn(item, k)) throw bad(`${p}.${k}`, 'This field is missing.');
      for (const [k, v] of Object.entries(item)) checkShape(t.object[k], v, `${p}.${k}`, k);
      return undefined;
    });
    return undefined;
  }
  if (def && typeof def === 'object') {
    if (!val || typeof val !== 'object' || Array.isArray(val)) throw bad(path, 'Expected a group.');
    for (const k of Object.keys(val))
      if (!Object.hasOwn(def, k)) throw bad(`${path}.${k}`, `“${k}” isn’t a field here.`);
    for (const k of Object.keys(def)) {
      if (!Object.hasOwn(val, k)) throw bad(`${path}.${k}`, 'This field is missing.');
      checkShape(def[k], val[k], `${path}.${k}`, k);
    }
    return undefined;
  }
  return undefined;
}

/**
 * MySQL's JSON type stores object keys sorted by length, so put them back in the default's
 * order for editing (the form follows key order).
 */
export function orderLike(def, val) {
  if (Array.isArray(val)) {
    const t = Array.isArray(def) && def.length ? def[0] : undefined;
    return val.map((v, i) => orderLike(Array.isArray(def) ? (def[i] ?? t) : undefined, v));
  }
  if (!val || typeof val !== 'object') return val;
  const keys = def && typeof def === 'object' && !Array.isArray(def) ? Object.keys(def) : [];
  const ordered = [
    ...keys.filter((k) => Object.hasOwn(val, k)),
    ...Object.keys(val).filter((k) => !keys.includes(k)),
  ];
  return Object.fromEntries(ordered.map((k) => [k, orderLike(def?.[k], val[k])]));
}

export const BLOCK_KEYS = Object.keys(DEFAULT_BLOCKS);
export const itemTemplateFor = (path) => ITEM_TEMPLATES[path] || null;

export function validateBlock(key, content) {
  if (!Object.hasOwn(DEFAULT_BLOCKS, key)) throw new HttpError(404, 'NOT_FOUND', 'Unknown block.');
  checkShape(DEFAULT_BLOCKS[key], content, key);
  return content;
}

/** Page bodies: the structured blocks RichBlocks renders (no HTML). */
export const PAGE_BLOCK_TYPES = ['h2', 'h3', 'p', 'ul', 'ol', 'notice'];
export const CORE_PAGES = ['about', 'terms', 'privacy', 'refund-policy'];
