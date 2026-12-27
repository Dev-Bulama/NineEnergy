import express from 'express';
import { z } from 'zod';
import { requireStaff, requirePermission } from '../middleware/auth.js';
import { audit } from '../auth/audit.js';
import { HttpError } from '../lib/errors.js';
import { invalidateContentCache } from '../services/content.js';
import { openingSchema, adminOpening, uniqueSlug } from '../content/careers.js';

/** Admin › Career & Jobs › Job listings: openings on /careers (content.manage). */
export function adminCareersRouter({ db }) {
  const r = express.Router();
  const can = [requireStaff({ db }), requirePermission('content.manage')];
  const id = (req) => z.coerce.number().int().positive().parse(req.params.id);
  const find = async (openingId) => {
    const row = await db('job_openings').where({ id: openingId }).first();
    if (!row) throw new HttpError(404, 'NOT_FOUND', 'Opening not found.');
    return row;
  };
  const columns = (o) => ({
    title: o.title,
    department: o.department,
    location: o.location,
    employment_type: o.employmentType,
    level: o.level,
    summary: o.summary,
    description: o.description,
    apply_email: o.applyEmail,
    apply_url: o.applyUrl,
    closes_on: o.closesOn,
    apply_on_site: o.applyOnSite,
    is_published: o.isPublished,
  });

  r.get('/admin/careers', ...can, async (_req, res) => {
    const rows = await db('job_openings').orderBy([{ column: 'sort' }, { column: 'id' }]);
    const counts = Object.fromEntries(
      (
        await db('job_applications')
          .groupBy('job_id')
          .select('job_id', db.raw("SUM(status = 'new') as fresh"))
          .count({ n: '*' })
      ).map((c) => [Number(c.job_id), { total: Number(c.n), new: Number(c.fresh) }]),
    );
    res.set('Cache-Control', 'no-store').json({
      items: rows.map((o) => ({
        ...adminOpening(o),
        applications: counts[Number(o.id)] || { total: 0, new: 0 },
      })),
    });
  });

  r.post('/admin/careers', ...can, async (req, res) => {
    const o = openingSchema.parse(req.body);
    const [{ max }] = await db('job_openings').max({ max: 'sort' });
    const [newId] = await db('job_openings').insert({
      ...columns(o),
      slug: await uniqueSlug(db, o.title),
      sort: Number(max || 0) + 10,
      published_at: o.isPublished ? new Date() : null,
    });
    const row = await find(newId);
    await audit(db, req, {
      action: 'career.create',
      entityType: 'job_opening',
      entityId: newId,
      after: adminOpening(row),
    });
    invalidateContentCache();
    res.status(201).json(adminOpening(row));
  });

  r.put('/admin/careers/:id', ...can, async (req, res) => {
    const before = await find(id(req));
    const o = openingSchema.parse(req.body);
    await db('job_openings')
      .where({ id: before.id })
      .update({
        ...columns(o),
        // The link stays the same once posted (it may have been shared); a renamed draft follows
        // its new title.
        slug: before.published_at ? before.slug : await uniqueSlug(db, o.title, before.id),
        published_at: before.published_at || (o.isPublished ? new Date() : null),
        updated_at: db.fn.now(),
      });
    const after = await find(before.id);
    await audit(db, req, {
      action: 'career.update',
      entityType: 'job_opening',
      entityId: before.id,
      before: adminOpening(before),
      after: adminOpening(after),
    });
    invalidateContentCache();
    res.json(adminOpening(after));
  });

  r.delete('/admin/careers/:id', ...can, async (req, res) => {
    const before = await find(id(req));
    // Applications (and their CVs) belong to this opening: keep them, hide the opening instead.
    if (await db('job_applications').where({ job_id: before.id }).first('id'))
      throw new HttpError(
        409,
        'HAS_APPLICATIONS',
        'This opening has applications. Unpublish it instead, so they’re kept.',
      );
    await db('job_openings').where({ id: before.id }).del();
    await audit(db, req, {
      action: 'career.delete',
      entityType: 'job_opening',
      entityId: before.id,
      before: adminOpening(before),
    });
    invalidateContentCache();
    res.status(204).end();
  });

  r.post('/admin/careers/order', ...can, async (req, res) => {
    const { ids } = z
      .object({ ids: z.array(z.number().int().positive()).max(500) })
      .parse(req.body);
    const all = (await db('job_openings').select('id')).map((x) => Number(x.id));
    if (
      ids.length !== all.length ||
      new Set(ids).size !== ids.length ||
      !ids.every((i) => all.includes(i))
    )
      throw new HttpError(422, 'VALIDATION_ERROR', 'Send every opening exactly once.');
    await db.transaction(async (trx) => {
      for (const [i, openingId] of ids.entries())
        await trx('job_openings')
          .where({ id: openingId })
          .update({ sort: (i + 1) * 10 });
    });
    await audit(db, req, { action: 'career.reorder', entityType: 'job_opening', after: { ids } });
    invalidateContentCache();
    const rows = await db('job_openings').orderBy([{ column: 'sort' }, { column: 'id' }]);
    res.json({ items: rows.map(adminOpening) });
  });

  return r;
}
