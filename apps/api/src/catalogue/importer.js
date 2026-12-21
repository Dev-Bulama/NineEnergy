import fs from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { parseJson } from '../lib/json.js';
import { vtpass } from '../vtpass/client.js';
import { nairaToKobo } from '../vtpass/mapping.js';
import { CATEGORY_DEFAULTS, fieldsFor, shortName } from './templates.js';

export const MEDIA_DIR = path.resolve(
  process.env.MEDIA_DIR || path.join(process.cwd(), 'storage', 'media'),
);

const DEFAULT_METER_TYPES = [
  { variation_code: 'prepaid', name: 'Prepaid', variation_amount: null, fixedPrice: 'No' },
  { variation_code: 'postpaid', name: 'Postpaid', variation_amount: null, fixedPrice: 'No' },
];

/** Fetch the whole VTpass catalogue (categories → services → variations). */
export async function fetchUpstream(client) {
  const errors = [];
  const categories = await client.categories();
  const out = [];
  for (const cat of categories) {
    let services = [];
    try {
      services = (await client.services(cat.identifier)) || [];
    } catch (err) {
      errors.push({ where: `services:${cat.identifier}`, message: err.message });
    }
    const svcs = [];
    for (const s of services) {
      let variations = [];
      const wantsVariations =
        s.product_type === 'fix' ||
        ['electricity-bill', 'tv-subscription', 'data', 'education'].includes(cat.identifier);
      if (wantsVariations) {
        try {
          const v = await client.variations(s.serviceID);
          variations = v?.variations || v?.varations || [];
        } catch (err) {
          errors.push({ where: `variations:${s.serviceID}`, message: err.message });
        }
      }
      if (cat.identifier === 'electricity-bill' && !variations.length)
        variations = DEFAULT_METER_TYPES;
      svcs.push({
        code: s.serviceID,
        name: s.name,
        image: s.image || null,
        productType: s.product_type === 'fix' ? 'fix' : 'flexible',
        min: nairaToKobo(s.minimium_amount ?? s.minimum_amount) ?? 0,
        max: nairaToKobo(s.maximum_amount) ?? 0,
        fee: s.convinience_fee ?? null,
        variations: variations.map((v, i) => ({
          code: v.variation_code,
          name: v.name,
          cost:
            v.variation_amount != null && Number(v.variation_amount) > 0
              ? nairaToKobo(v.variation_amount)
              : null,
          fixed: String(v.fixedPrice).toLowerCase() === 'yes',
          sort: i,
        })),
      });
    }
    out.push({ slug: cat.identifier, name: cat.name, services: svcs });
  }
  return { categories: out, errors };
}

/** Compare upstream with what we have. */
export async function diffCatalogue(db, upstream) {
  const [cats, services, variations] = await Promise.all([
    db('service_categories').select('id', 'slug'),
    db('services')
      .where({ provider: 'vtpass' })
      .select('id', 'code', 'name', 'min_amount', 'max_amount', 'provider_fee', 'is_active'),
    db('service_variations as v')
      .join('services as s', 's.id', 'v.service_id')
      .where('s.provider', 'vtpass')
      .select('v.id', 'v.code', 'v.name', 'v.cost_price', 's.code as service_code'),
  ]);
  const catSet = new Set(cats.map((c) => c.slug));
  const svcByCode = new Map(services.map((s) => [s.code, s]));
  const varByKey = new Map(variations.map((v) => [`${v.service_code}|${v.code}`, v]));
  const seenSvc = new Set();
  const seenVar = new Set();
  const d = {
    newCategories: [],
    newServices: [],
    changedServices: [],
    missingServices: [],
    newVariations: [],
    priceChanges: [],
    removedVariations: [],
  };

  for (const c of upstream.categories) {
    if (!catSet.has(c.slug)) d.newCategories.push({ slug: c.slug, name: c.name });
    for (const s of c.services) {
      seenSvc.add(s.code);
      const cur = svcByCode.get(s.code);
      if (!cur)
        d.newServices.push({
          code: s.code,
          name: s.name,
          category: c.slug,
          variations: s.variations.length,
          configurable: Boolean(fieldsFor(c.slug, s.code).fields),
        });
      else {
        const changes = {};
        if (cur.name !== s.name) changes.name = [cur.name, s.name];
        if (Number(cur.min_amount) !== s.min) changes.min = [Number(cur.min_amount), s.min];
        if (Number(cur.max_amount) !== s.max) changes.max = [Number(cur.max_amount), s.max];
        if (Object.keys(changes).length) d.changedServices.push({ code: s.code, changes });
      }
      for (const v of s.variations) {
        const key = `${s.code}|${v.code}`;
        seenVar.add(key);
        const cv = varByKey.get(key);
        if (!cv) {
          if (cur)
            d.newVariations.push({ service: s.code, code: v.code, name: v.name, cost: v.cost });
        } else if ((cv.cost_price == null ? null : Number(cv.cost_price)) !== v.cost) {
          d.priceChanges.push({
            service: s.code,
            code: v.code,
            name: v.name,
            from: cv.cost_price == null ? null : Number(cv.cost_price),
            to: v.cost,
          });
        }
      }
    }
  }
  for (const s of services)
    if (!seenSvc.has(s.code)) d.missingServices.push({ code: s.code, name: s.name });
  for (const v of variations)
    if (!seenVar.has(`${v.service_code}|${v.code}`) && seenSvc.has(v.service_code))
      d.removedVariations.push({ service: v.service_code, code: v.code, name: v.name });
  d.summary = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v.length]));
  return d;
}

/** Fetch + diff, saved as a "previewed" import run the admin confirms. */
export async function previewCatalogue(db, userId) {
  const client = await vtpass(db);
  const upstream = await fetchUpstream(client);
  const diff = await diffCatalogue(db, upstream);
  const [id] = await db('vtpass_import_runs').insert({
    kind: 'catalogue',
    status: 'previewed',
    counts: JSON.stringify(diff.summary),
    errors: JSON.stringify(upstream.errors.slice(0, 200)),
    payload: JSON.stringify({ upstream, diff }),
    created_by: userId,
  });
  return { runId: id, diff, errors: upstream.errors };
}

/**
 * Apply an upstream snapshot: upsert categories/services/variations, record price changes,
 * hide services VTpass no longer lists (never deleted). New services start inactive unless
 * `activateNew` (and only if we know how to render their form).
 */
export async function applyUpstream(
  db,
  upstream,
  { activateNew = false, userId = null, source = 'import' } = {},
) {
  const counts = {
    categories: 0,
    services: 0,
    newServices: 0,
    variations: 0,
    priceChanges: 0,
    hidden: 0,
  };
  const imagesToCache = [];
  await db.transaction(async (trx) => {
    const seen = new Set();
    for (const c of upstream.categories) {
      const def = CATEGORY_DEFAULTS[c.slug] || {};
      await trx('service_categories')
        .insert({
          slug: c.slug,
          name: def.name || c.name,
          icon: def.icon || null,
          sort: def.sort ?? 50,
        })
        .onConflict('slug')
        .ignore();
      const cat = await trx('service_categories').where({ slug: c.slug }).first('id');
      counts.categories += 1;
      for (const [i, s] of c.services.entries()) {
        seen.add(s.code);
        const { verify, fields } = fieldsFor(c.slug, s.code);
        const existing = await trx('services').where({ code: s.code }).first();
        const row = {
          category_id: cat.id,
          name: s.name,
          short_name: shortName(s.code, s.name),
          image_url: s.image,
          product_type: s.productType,
          min_amount: s.min,
          max_amount: s.max,
          provider_fee: s.fee,
          upstream_missing: false,
          synced_at: new Date(),
        };
        let serviceId;
        if (existing) {
          await trx('services').where({ id: existing.id }).update(row);
          serviceId = existing.id;
        } else {
          [serviceId] = await trx('services').insert({
            ...row,
            code: s.code,
            provider: 'vtpass',
            verify,
            sort: i,
            is_active: Boolean(activateNew && fields),
          });
          counts.newServices += 1;
          if (fields) {
            await trx('service_fields').insert(
              fields.map((f, n) => ({
                service_id: serviceId,
                key: f.key,
                label: f.label,
                type: f.type,
                required: f.required !== false,
                placeholder: f.placeholder || null,
                help: f.help || null,
                options: f.options ? JSON.stringify(f.options) : null,
                validation: f.validation ? JSON.stringify(f.validation) : null,
                sort: n,
              })),
            );
          }
        }
        if (s.image && (!existing || existing.image_url !== s.image || !existing.image_path))
          imagesToCache.push({ id: serviceId, code: s.code, url: s.image });
        counts.services += 1;

        const curVars = await trx('service_variations').where({ service_id: serviceId });
        const byCode = new Map(curVars.map((v) => [v.code, v]));
        const upCodes = new Set();
        for (const v of s.variations) {
          upCodes.add(v.code);
          const cur = byCode.get(v.code);
          if (!cur) {
            await trx('service_variations').insert({
              service_id: serviceId,
              code: v.code,
              name: v.name,
              cost_price: v.cost,
              fixed_price: v.fixed && v.cost != null,
              sort: v.sort,
            });
          } else {
            const oldCost = cur.cost_price == null ? null : Number(cur.cost_price);
            if (oldCost !== v.cost) {
              await trx('price_changes').insert({
                variation_id: cur.id,
                old_cost: oldCost,
                new_cost: v.cost,
                source,
                created_by: userId,
              });
              counts.priceChanges += 1;
            }
            await trx('service_variations')
              .where({ id: cur.id })
              .update({
                name: v.name,
                cost_price: v.cost,
                fixed_price: v.fixed && v.cost != null,
                upstream_missing: false,
                sort: v.sort,
              });
          }
          counts.variations += 1;
        }
        const gone = curVars.filter((v) => !upCodes.has(v.code)).map((v) => v.id);
        if (gone.length)
          await trx('service_variations')
            .whereIn('id', gone)
            .update({ upstream_missing: true, is_active: false });
      }
    }
    const missing = await trx('services')
      .where({ provider: 'vtpass', upstream_missing: false })
      .whereNotIn('code', [...seen])
      .select('id');
    if (missing.length) {
      await trx('services')
        .whereIn(
          'id',
          missing.map((m) => m.id),
        )
        .update({ upstream_missing: true, is_active: false });
      counts.hidden = missing.length;
    }
  });
  cacheImages(db, imagesToCache).catch((err) =>
    logger.warn({ err: err.message }, 'image cache failed'),
  );
  return counts;
}

export async function confirmCatalogueImport(db, runId, { activateNew, userId }) {
  const run = await db('vtpass_import_runs').where({ id: runId, kind: 'catalogue' }).first();
  if (!run) throw new HttpError(404, 'NOT_FOUND', 'Import not found.');
  if (run.status !== 'previewed')
    throw new HttpError(
      409,
      'ALREADY_APPLIED',
      'This import was already applied. Run a new preview.',
    );
  const { upstream } = parseJson(run.payload, {});
  await db('vtpass_import_runs').where({ id: runId }).update({ status: 'running' });
  try {
    const counts = await applyUpstream(db, upstream, { activateNew, userId, source: 'import' });
    await db('vtpass_import_runs')
      .where({ id: runId })
      .update({
        status: 'completed',
        counts: JSON.stringify(counts),
        payload: null,
        finished_at: new Date(),
      });
    return counts;
  } catch (err) {
    await db('vtpass_import_runs')
      .where({ id: runId })
      .update({
        status: 'failed',
        errors: JSON.stringify([{ message: err.message }]),
        finished_at: new Date(),
      });
    throw err;
  }
}

/** Scheduled sync: same as import, but new services stay hidden for an admin to review. */
export async function syncCatalogue(db) {
  const client = await vtpass(db);
  const upstream = await fetchUpstream(client);
  const counts = await applyUpstream(db, upstream, { activateNew: false, source: 'sync' });
  await db('vtpass_import_runs').insert({
    kind: 'sync',
    status: 'completed',
    counts: JSON.stringify(counts),
    errors: JSON.stringify(upstream.errors.slice(0, 200)),
    finished_at: new Date(),
  });
  return counts;
}

/** Download service logos (≤ 300 KB, images only) so pages don't hot-link VTpass. */
async function cacheImages(db, items) {
  if (!items.length) return;
  await fs.mkdir(path.join(MEDIA_DIR, 'services'), { recursive: true });
  for (const it of items) {
    try {
      const res = await fetch(it.url, { signal: AbortSignal.timeout(10_000) });
      const type = res.headers.get('content-type') || '';
      const ext = {
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp',
        'image/gif': 'gif',
      }[type.split(';')[0].trim()];
      if (!res.ok || !ext) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > 300_000) continue;
      const name = `${it.code.replace(/[^a-z0-9-]/gi, '')}.${ext}`;
      await fs.writeFile(path.join(MEDIA_DIR, 'services', name), buf);
      await db('services')
        .where({ id: it.id })
        .update({ image_path: `services/${name}` });
    } catch {
      /* keep the fallback icon */
    }
  }
}
