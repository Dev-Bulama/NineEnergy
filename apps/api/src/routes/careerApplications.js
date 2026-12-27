import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { requireStaff, requirePermission } from '../middleware/auth.js';
import { audit } from '../auth/audit.js';
import { HttpError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { saveUpload, sendUpload } from '../lib/uploads.js';
import { sendEmail } from '../messaging/index.js';
import { getOpening } from '../services/content.js';
import { applicationSchema, APPLICATION_STATUSES } from '../content/careers.js';
import { makeLimiter } from './limits.js';
import { notifyStaff } from '../admin/workQueue.js';

const SLUG = /^[a-z0-9-]{1,120}$/;

const serialize = (a) => ({
  id: a.public_id,
  job: { id: Number(a.job_id), title: a.job_title, slug: a.job_slug },
  fullName: a.full_name,
  email: a.email,
  phone: a.phone,
  location: a.location,
  link: a.link,
  coverLetter: a.cover_letter,
  cv: a.cv_upload_id ? { name: a.cv_name, size: a.cv_size } : null,
  status: a.status,
  notes: a.notes,
  createdAt: a.created_at,
  updatedAt: a.updated_at,
});

const base = (db) =>
  db('job_applications as a')
    .join('job_openings as j', 'j.id', 'a.job_id')
    .leftJoin('uploads as f', 'f.id', 'a.cv_upload_id')
    .select(
      'a.*',
      'j.title as job_title',
      'j.slug as job_slug',
      'f.original_name as cv_name',
      'f.size as cv_size',
    );

/** Applying for a job on the site, and Admin › Career & Jobs › Applications. */
export function careerApplicationsRouter({ db, limits }) {
  const r = express.Router();

  r.post('/careers/:slug/apply', makeLimiter('apply', limits), async (req, res) => {
    const job = SLUG.test(req.params.slug) ? await getOpening(db, req.params.slug) : null;
    if (!job) throw new HttpError(404, 'NOT_FOUND', 'This role isn’t open any more.');
    if (!job.applyOnSite)
      throw new HttpError(409, 'APPLY_ELSEWHERE', 'Apply for this role by email or on its form.');
    const data = applicationSchema.parse(req.body || {});
    if (data.website) return res.status(201).json({ ok: true }); // a bot filled the honeypot
    const row = await db('job_openings')
      .where({ slug: req.params.slug })
      .first('id', 'apply_email');
    const cv = await saveUpload(db, {
      ownerId: null,
      purpose: 'cv',
      fileName: data.cv.name,
      contentBase64: data.cv.content,
      allowed: ['application/pdf'],
      maxBytes: 5_000_000,
      field: 'cv',
    }).catch((err) => {
      if (err.details?.fields?.cv?.startsWith('Upload'))
        err.details.fields.cv = 'Attach your CV as a PDF.';
      if (err.details?.fields?.cv) err.message = err.details.fields.cv;
      throw err;
    });
    const publicId = crypto.randomUUID();
    await db('job_applications').insert({
      public_id: publicId,
      job_id: row.id,
      full_name: data.fullName,
      email: data.email,
      phone: data.phone,
      location: data.location,
      link: data.link,
      cover_letter: data.coverLetter,
      cv_upload_id: cv.id,
    });
    notifyStaff(db, 'careers.applications', {
      type: 'staff.application_new',
      title: `New application: ${job.title}`,
      body: `${data.fullName} applied.`,
      link: '/admin/careers?tab=applications',
    });
    sendEmail(data.email, 'job_application', { name: data.fullName, title: job.title }).catch(
      (err) => logger.warn({ err: err.message }, 'application receipt failed'),
    );
    if (row.apply_email)
      sendEmail(row.apply_email, 'job_application_staff', {
        name: data.fullName,
        title: job.title,
      }).catch((err) => logger.warn({ err: err.message }, 'application alert failed'));
    res.status(201).json({
      ok: true,
      message: `Thanks, ${data.fullName.split(' ')[0]}! We’ve received your application for ${job.title}.`,
    });
  });

  // ── Admin ──
  const can = [requireStaff({ db }), requirePermission('careers.applications')];
  const pid = (req) => z.uuid().parse(req.params.id);
  const find = async (id) => {
    const a = await base(db).where('a.public_id', id).first();
    if (!a) throw new HttpError(404, 'NOT_FOUND', 'Application not found.');
    return a;
  };

  r.get('/admin/careers/applications', ...can, async (req, res) => {
    const q = z
      .object({
        job: z.coerce.number().int().positive().optional(),
        status: z.enum(APPLICATION_STATUSES).optional(),
        q: z.string().trim().max(80).optional(),
        page: z.coerce.number().int().min(1).default(1),
      })
      .parse(req.query);
    const list = base(db);
    if (q.job) list.where('a.job_id', q.job);
    if (q.status) list.where('a.status', q.status);
    if (q.q) {
      const like = `%${q.q.replace(/[%_\\]/g, '\\$&')}%`;
      list.where((w) => w.where('a.full_name', 'like', like).orWhere('a.email', 'like', like));
    }
    const [{ n }] = await list.clone().clearSelect().count({ n: '*' });
    const rows = await list
      .orderBy('a.id', 'desc')
      .limit(25)
      .offset((q.page - 1) * 25);
    const counts = await db('job_applications')
      .groupBy('status')
      .select('status')
      .count({ n: '*' });
    res.set('Cache-Control', 'no-store').json({
      items: rows.map(serialize),
      total: Number(n),
      counts: Object.fromEntries(counts.map((c) => [c.status, Number(c.n)])),
    });
  });

  r.get('/admin/careers/applications/:id', ...can, async (req, res) => {
    res.set('Cache-Control', 'no-store').json(serialize(await find(pid(req))));
  });

  r.get('/admin/careers/applications/:id/cv', ...can, async (req, res) => {
    const a = await find(pid(req));
    const file = a.cv_upload_id && (await db('uploads').where({ id: a.cv_upload_id }).first());
    if (!file) throw new HttpError(404, 'NOT_FOUND', 'No CV attached.');
    await audit(db, req, {
      action: 'careers.cv_view',
      entityType: 'job_application',
      entityId: a.public_id,
    });
    await sendUpload(res, file, { inline: req.query.download !== '1' });
  });

  r.put('/admin/careers/applications/:id', ...can, async (req, res) => {
    const a = await find(pid(req));
    const body = z
      .object({
        status: z.enum(APPLICATION_STATUSES).optional(),
        notes: z.string().trim().max(5000).nullable().optional(),
      })
      .strict()
      .parse(req.body || {});
    await db('job_applications')
      .where({ id: a.id })
      .update({
        ...(body.status ? { status: body.status } : {}),
        ...(body.notes !== undefined ? { notes: body.notes || null } : {}),
        updated_by: req.user.id,
      });
    await audit(db, req, {
      action: 'careers.application_update',
      entityType: 'job_application',
      entityId: a.public_id,
      before: { status: a.status },
      after: { status: body.status ?? a.status },
    });
    res.json(serialize(await find(a.public_id)));
  });

  return r;
}
