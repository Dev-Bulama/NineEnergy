import { z } from 'zod';
import { phoneSchema } from '@nine/shared/schemas/auth';

/**
 * Gas & oil "coming soon": who wants to hear when delivery launches. Joining twice is fine
 * (same answer, no new row), and the answer never says whether an email was already listed.
 */
/** Coming-soon products people can ask to hear about: gas and oil delivery, NECO PINs. */
export const PRODUCTS = ['gas', 'oil', 'neco'];

const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address').max(190));

export const joinSchema = z
  .object({
    product: z.enum(PRODUCTS),
    email: email.optional(),
    phone: z.union([phoneSchema, z.literal('').transform(() => undefined)]).optional(),
    platform: z.enum(['web', 'ios', 'android']).default('web'),
    website: z.string().max(200).optional(), // honeypot
  })
  .strict();

export async function joinWaitlist(db, user, input) {
  if (input.website) return; // bots
  const row = { product: input.product, platform: input.platform };
  if (user) {
    await db('waitlist')
      .insert({ ...row, user_id: user.id })
      .onConflict(['product', 'user_id'])
      .ignore();
    return;
  }
  await db('waitlist')
    .insert({ ...row, email: input.email, phone: input.phone || null })
    .onConflict(['product', 'email'])
    .ignore();
}

/** Products this customer has asked about. */
export async function myWaitlist(db, userId) {
  return db('waitlist').where({ user_id: userId }).pluck('product');
}

const listRows = (db) =>
  db('waitlist as w')
    .leftJoin('users as u', 'u.id', 'w.user_id')
    .orderBy('w.created_at', 'desc')
    .orderBy('w.id', 'desc')
    .select(
      'w.id',
      'w.product',
      'w.platform',
      'w.created_at',
      'w.notified_at',
      db.raw('COALESCE(u.email, w.email) as email'),
      db.raw('COALESCE(u.phone, w.phone) as phone'),
      db.raw("TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))) as name"),
      'u.public_id as user_public_id',
    );

const out = (r) => ({
  id: r.id,
  product: r.product,
  name: r.name || null,
  email: r.email,
  phone: r.phone,
  platform: r.platform,
  customer: r.user_public_id || null,
  joinedAt: r.created_at,
});

export async function waitlistSummary(db, { product, page = 1, pageSize = 50 } = {}) {
  const counts = Object.fromEntries(
    (await db('waitlist').groupBy('product').select('product').count({ n: '*' })).map((r) => [
      r.product,
      Number(r.n),
    ]),
  );
  const q = listRows(db).modify((x) => product && x.where('w.product', product));
  const [{ total }] = await db('waitlist')
    .modify((x) => product && x.where({ product }))
    .count({ total: '*' });
  const rows = await q.limit(pageSize).offset((page - 1) * pageSize);
  return {
    counts: Object.fromEntries(PRODUCTS.map((p) => [p, counts[p] || 0])),
    total: Number(total),
    page,
    pageSize,
    items: rows.map(out),
  };
}

export async function waitlistExport(db, { product } = {}) {
  const rows = await listRows(db).modify((x) => product && x.where('w.product', product));
  return rows.map(out);
}
