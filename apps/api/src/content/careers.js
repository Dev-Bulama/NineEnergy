import { z } from 'zod';

/**
 * Careers: job openings shown on /careers. Applicants apply on the site (form with a CV,
 * read in Admin › Career & Jobs › Applications), by email, or on an external form.
 */
export const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'contract', 'internship'];
export const LEVELS = ['entry', 'mid', 'senior', 'lead'];

const text = (max) => z.string().trim().min(1, 'Required').max(max);
const optional = (schema) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), schema.nullable());

export const openingSchema = z
  .object({
    title: text(150),
    department: text(80),
    location: text(120),
    employmentType: z.enum(EMPLOYMENT_TYPES),
    level: optional(z.enum(LEVELS)).default(null),
    summary: text(300),
    // Plain text: blank lines separate paragraphs; lines starting "- " become a bulleted list.
    description: text(8000),
    applyEmail: optional(
      z.string().trim().toLowerCase().email('Enter a valid email address').max(190),
    ),
    applyUrl: optional(
      z
        .string()
        .trim()
        .max(500)
        .url('Enter a full link, starting https://')
        .refine((u) => u.startsWith('https://'), 'The link must start with https://'),
    ),
    closesOn: optional(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2027-01-31')),
    applyOnSite: z.boolean().default(true),
    isPublished: z.boolean(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (!v.applyOnSite && !v.applyEmail && !v.applyUrl)
      ctx.addIssue({
        code: 'custom',
        path: ['applyEmail'],
        message: 'Turn on the application form, or add an email address or a link',
      });
  });

/** Today's date in Lagos (YYYY-MM-DD): an opening is listed up to and including closes_on. */
export const todayInLagos = () =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });

const dateOnly = (d) => {
  if (!d) return null;
  if (typeof d === 'string') return d.slice(0, 10);
  // DATE columns arrive as local-midnight Date objects from mysql2.
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export const publicOpening = (r) => ({
  slug: r.slug,
  title: r.title,
  department: r.department,
  location: r.location,
  employmentType: r.employment_type,
  level: r.level || null,
  summary: r.summary,
  description: r.description,
  applyEmail: r.apply_email,
  applyUrl: r.apply_url,
  applyOnSite: r.apply_on_site === undefined ? true : Boolean(r.apply_on_site),
  closesOn: dateOnly(r.closes_on),
  postedAt: r.published_at,
});

export const adminOpening = (r) => ({
  id: Number(r.id),
  ...publicOpening(r),
  sort: r.sort,
  isPublished: Boolean(r.is_published),
  isOpen: !r.closes_on || dateOnly(r.closes_on) >= todayInLagos(),
  updatedAt: r.updated_at,
});

/** URL slug from a title: "Senior Backend Engineer (Node)" → "senior-backend-engineer-node". */
export function slugify(title) {
  return (
    String(title)
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 100) || 'role'
  );
}

/** A slug not used by another opening (adds -2, -3, … when titles repeat). */
export async function uniqueSlug(db, title, exceptId = null) {
  const base = slugify(title);
  for (let n = 1; ; n += 1) {
    const slug = n === 1 ? base : `${base}-${n}`;
    const q = db('job_openings').where({ slug });
    if (exceptId) q.whereNot({ id: exceptId });
    if (!(await q.first('id'))) return slug;
  }
}

/** Published openings that haven't closed, in the admin's order. */
export function listOpenOpenings(db) {
  return db('job_openings')
    .where({ is_published: true })
    .andWhere((q) => q.whereNull('closes_on').orWhere('closes_on', '>=', todayInLagos()))
    .orderBy([{ column: 'sort' }, { column: 'id' }]);
}

// ── Applications ────────────────────────────────────────────────────────────

export const APPLICATION_STATUSES = [
  'new',
  'reviewing',
  'shortlisted',
  'interview',
  'rejected',
  'hired',
];

export const applicationSchema = z
  .object({
    fullName: text(150),
    email: z.string().trim().toLowerCase().email('Enter a valid email address').max(190),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[\d\s()-]{7,20}$/, 'Enter a valid phone number'),
    location: optional(z.string().trim().max(120)),
    link: optional(
      z
        .string()
        .trim()
        .max(500)
        .url('Enter a full link, starting https://')
        .refine((u) => /^https?:\/\//.test(u), 'Enter a full link, starting https://'),
    ),
    coverLetter: optional(z.string().trim().max(5000)),
    cv: z.object({
      name: z.string().max(200),
      content: z.string().min(1, 'Attach your CV').max(7_000_000),
    }),
    consent: z.literal(true, { error: 'Please agree so we can keep your application' }),
    website: z.string().max(0).optional(), // honeypot
  })
  .strict();
