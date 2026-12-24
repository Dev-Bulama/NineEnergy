import { HttpError } from '../lib/errors.js';
import { parseJson } from '../lib/json.js';
import { unitPrice } from './pricing.js';

export const loadRules = (db) => db('pricing_rules').where({ is_active: true });

// A logo an admin uploaded wins over the one copied from VTpass.
export const imageUrl = (s) => {
  const p = s.logo_path || s.image_path;
  return p ? `/media/${p}` : null;
};

function serializeService(
  s,
  { fields = [], variations = [], rules = [], tier = 'customer', category },
) {
  const ctx = { categoryId: s.category_id, serviceId: s.id, tier };
  return {
    code: s.code,
    name: s.name,
    shortName: s.short_name || s.name,
    category: category?.slug,
    categoryName: category?.name,
    image: imageUrl(s),
    productType: s.product_type,
    minAmount: Number(s.min_amount) || 100,
    maxAmount: Number(s.max_amount) || 0,
    verify: s.verify,
    featured: Boolean(s.is_featured),
    fields: fields.map((f) => ({
      key: f.key,
      label: f.label,
      type: f.type,
      required: Boolean(f.required),
      placeholder: f.placeholder,
      help: f.help,
      options: parseJson(f.options, null),
      validation: parseJson(f.validation, null),
    })),
    variations: variations.map((v) => ({
      code: v.code,
      name: v.name,
      fixedPrice: Boolean(v.fixed_price),
      price: v.fixed_price ? unitPrice(v, rules, { ...ctx, variationId: v.id }) : null,
    })),
  };
}

/** Everything a customer can buy right now, with selling prices for their tier. */
export async function publicCatalogue(db, tier = 'customer') {
  const [cats, services, fields, variations, rules] = await Promise.all([
    db('service_categories').where({ is_active: true }).orderBy('sort'),
    db('services').where({ is_active: true, upstream_missing: false }).orderBy(['sort', 'name']),
    db('service_fields').orderBy('sort'),
    db('service_variations').where({ is_active: true }).orderBy(['sort', 'id']),
    loadRules(db),
  ]);
  const byService = (rows) =>
    rows.reduce((m, r) => m.set(r.service_id, [...(m.get(r.service_id) || []), r]), new Map());
  const f = byService(fields);
  const v = byService(variations);
  return cats
    .map((c) => ({
      slug: c.slug,
      name: c.name,
      icon: c.icon,
      services: services
        .filter((s) => s.category_id === c.id && f.has(s.id))
        .map((s) =>
          serializeService(s, {
            fields: f.get(s.id),
            variations: v.get(s.id) || [],
            rules,
            tier,
            category: c,
          }),
        ),
    }))
    .filter((c) => c.services.length);
}

/** Load an active service with fields/variations for purchase or display. */
export async function loadService(db, code, { forPurchase = false } = {}) {
  const s = await db('services')
    .where({ code: String(code).slice(0, 80) })
    .first();
  if (!s || !s.is_active || s.upstream_missing) {
    throw new HttpError(
      forPurchase ? 422 : 404,
      'SERVICE_UNAVAILABLE',
      'This service isn’t available right now.',
    );
  }
  const [category, fields, variations] = await Promise.all([
    db('service_categories').where({ id: s.category_id }).first(),
    db('service_fields').where({ service_id: s.id }).orderBy('sort'),
    db('service_variations').where({ service_id: s.id, is_active: true }).orderBy(['sort', 'id']),
  ]);
  if (!fields.length)
    throw new HttpError(422, 'SERVICE_UNAVAILABLE', 'This service isn’t available right now.');
  return { service: s, category, fields, variations };
}

export async function serviceDetail(db, code, tier) {
  const { service, category, fields, variations } = await loadService(db, code);
  return serializeService(service, {
    fields,
    variations,
    rules: await loadRules(db),
    tier,
    category,
  });
}
