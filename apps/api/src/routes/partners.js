import express from 'express';
import { z } from 'zod';
import { requireStaff, requirePermission } from '../middleware/auth.js';
import { audit } from '../auth/audit.js';
import { HttpError } from '../lib/errors.js';
import { saveLogo, removeLogo } from '../content/images.js';

const partnerSchema = z.object({
  name: z.string().trim().min(2, 'Enter the partner’s name.').max(120),
  url: z
    .string()
    .trim()
    .max(500)
    .refine((v) => !v || /^https:\/\/[^\s]+$/i.test(v), 'Links must start with https://')
    .default(''),
  isActive: z.boolean().default(true),
  // A new logo, base64 (PNG, JPG or WebP). Required when adding a partner.
  logo: z.string().max(3_000_000).optional(),
});

const serialize = (p) => ({
  id: p.id,
  name: p.name,
  url: p.url || null,
  logo: `/media/${p.logo_path}`,
  isActive: Boolean(p.is_active),
  sort: p.sort,
});

/**
 * Partner logos: the sliding strip on the app's welcome screen. Anyone can list the active
 * ones (the screen shows before sign-in); Content managers add, edit, reorder and remove.
 */
export function partnersRouter({ db }) {
  const r = express.Router();
  const can = [requireStaff({ db }), requirePermission('content.manage')];
  const id = (req) => z.coerce.number().int().positive().parse(req.params.id);
  const find = async (partnerId) => {
    const row = await db('partners').where({ id: partnerId }).first();
    if (!row) throw new HttpError(404, 'NOT_FOUND', 'Partner not found.');
    return row;
  };
  const ordered = () => db('partners').orderBy([{ column: 'sort' }, { column: 'id' }]);

  r.get('/partners', async (_req, res) => {
    const rows = await ordered().where({ is_active: true }).limit(50);
    res.set('Cache-Control', 'public, max-age=300').json({
      items: rows.map(({ id: pid, name, url, logo_path: logo }) => ({
        id: pid,
        name,
        url: url || null,
        logo: `/media/${logo}`,
      })),
    });
  });

  r.get('/admin/partners', ...can, async (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ items: (await ordered()).map(serialize) });
  });

  r.post('/admin/partners', ...can, async (req, res) => {
    const body = partnerSchema.parse(req.body);
    if (!body.logo)
      throw new HttpError(422, 'VALIDATION_ERROR', 'Choose a logo.', {
        fields: { logo: 'Choose a logo.' },
      });
    const logoPath = await saveLogo(body.logo, 'partners');
    const [{ max }] = await db('partners').max({ max: 'sort' });
    const [newId] = await db('partners').insert({
      name: body.name,
      url: body.url || null,
      is_active: body.isActive,
      logo_path: logoPath,
      sort: Number(max || 0) + 10,
    });
    const row = await find(newId);
    await audit(db, req, {
      action: 'partner.create',
      entityType: 'partner',
      entityId: newId,
      after: serialize(row),
    });
    res.status(201).json(serialize(row));
  });

  r.put('/admin/partners/:id', ...can, async (req, res) => {
    const before = await find(id(req));
    const body = partnerSchema.parse(req.body);
    const logoPath = body.logo ? await saveLogo(body.logo, 'partners') : before.logo_path;
    await db('partners')
      .where({ id: before.id })
      .update({
        name: body.name,
        url: body.url || null,
        is_active: body.isActive,
        logo_path: logoPath,
        updated_at: db.fn.now(),
      });
    if (logoPath !== before.logo_path) await removeLogo(before.logo_path);
    const row = await find(before.id);
    await audit(db, req, {
      action: 'partner.update',
      entityType: 'partner',
      entityId: row.id,
      before: serialize(before),
      after: serialize(row),
    });
    res.json(serialize(row));
  });

  /** Save the order shown on the strip: the full list of ids, first to last. */
  r.put('/admin/partners-order', ...can, async (req, res) => {
    const { ids } = z
      .object({ ids: z.array(z.number().int().positive()).max(200) })
      .parse(req.body);
    await db.transaction(async (trx) => {
      for (const [i, pid] of ids.entries())
        await trx('partners')
          .where({ id: pid })
          .update({ sort: (i + 1) * 10 });
    });
    await audit(db, req, { action: 'partner.reorder', entityType: 'partner', after: { ids } });
    res.json({ items: (await ordered()).map(serialize) });
  });

  r.delete('/admin/partners/:id', ...can, async (req, res) => {
    const row = await find(id(req));
    await db('partners').where({ id: row.id }).del();
    await removeLogo(row.logo_path);
    await audit(db, req, {
      action: 'partner.delete',
      entityType: 'partner',
      entityId: row.id,
      before: serialize(row),
    });
    res.json({ ok: true });
  });

  return r;
}
