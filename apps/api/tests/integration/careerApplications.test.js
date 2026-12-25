import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { browser, lastMessage } from './helpers/client.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { staff, lastAudit } = fixtures(db, app);
const visitor = browser(app);

const PDF = Buffer.from('%PDF-1.4\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF\n').toString('base64');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0]).toString(
  'base64',
);
const APPLY = {
  fullName: 'Amina Yusuf',
  email: 'Amina.Yusuf@example.com',
  phone: '0803 123 4567',
  location: 'Kano',
  link: 'https://linkedin.com/in/amina',
  coverLetter: 'I have led support teams for five years.',
  cv: { name: 'Amina CV.pdf', content: PDF },
  consent: true,
};
const ROLE = {
  title: 'Field Sales Officer',
  department: 'Sales',
  location: 'Kano',
  employmentType: 'full_time',
  summary: 'Grow our agent network.',
  description: 'Visit shops and sign up agents.',
  applyEmail: 'hr@example.com',
  applyUrl: '',
  closesOn: '',
  isPublished: true,
};
let editor;
let hr;
let job;

beforeAll(async () => {
  editor = await staff(['content_manager']);
  hr = await staff(['admin']);
  job = (await editor.c.post(`${A}/admin/careers`, ROLE)).body;
});
afterAll(async () => {
  await db('job_applications').del();
  await db('job_openings').del();
  await db.destroy();
});

describe('job applications', () => {
  it('validates the form and accepts only a PDF CV', async () => {
    let res = await visitor.post(`${A}/careers/${job.slug}/apply`, { ...APPLY, email: 'nope' });
    expect(res.status).toBe(422);
    expect(res.body.error.details.fields.email).toBeTruthy();
    res = await visitor.post(`${A}/careers/${job.slug}/apply`, { ...APPLY, consent: false });
    expect(res.status).toBe(422);
    res = await visitor.post(`${A}/careers/${job.slug}/apply`, {
      ...APPLY,
      cv: { name: 'me.png', content: PNG },
    });
    expect(res.status).toBe(422);
    expect(res.body.error.details.fields.cv).toMatch(/PDF/);
    expect((await visitor.post(`${A}/careers/no-such-role/apply`, APPLY)).status).toBe(404);
  });

  it('takes an application, emails the applicant and the hiring inbox', async () => {
    const res = await visitor.post(`${A}/careers/${job.slug}/apply`, APPLY);
    expect(res.status).toBe(201);
    expect(res.body.message).toMatch(/Thanks, Amina/);
    expect(lastMessage('amina.yusuf@example.com', 'job_application')).toBeTruthy();
    expect(lastMessage('hr@example.com', 'job_application_staff')).toBeTruthy();
    // A bot filling the hidden field gets a polite answer and nothing is stored.
    await visitor.post(`${A}/careers/${job.slug}/apply`, { ...APPLY, website: 'x' });
    const [{ n }] = await db('job_applications').where({ job_id: job.id }).count({ n: '*' });
    expect(Number(n)).toBe(1);
  });

  it('shows applications to people with the careers permission only', async () => {
    expect((await editor.c.get(`${A}/admin/careers/applications`)).status).toBe(403);
    const list = await hr.c.get(`${A}/admin/careers/applications?job=${job.id}`);
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(1);
    const a = list.body.items[0];
    expect(a).toMatchObject({
      fullName: 'Amina Yusuf',
      email: 'amina.yusuf@example.com',
      status: 'new',
      job: { title: ROLE.title },
      cv: { name: 'Amina CV.pdf' },
    });
    const openings = await editor.c.get(`${A}/admin/careers`);
    expect(openings.body.items.find((o) => o.id === job.id).applications).toEqual({
      total: 1,
      new: 1,
    });

    const cv = await hr.c.get(`${A}/admin/careers/applications/${a.id}/cv`);
    expect(cv.status).toBe(200);
    expect(cv.headers['content-type']).toMatch(/pdf/);
    expect(await lastAudit('careers.cv_view', a.id)).toBeTruthy();
    expect((await visitor.get(`${A}/admin/careers/applications/${a.id}/cv`)).status).toBe(401);

    const upd = await hr.c.put(`${A}/admin/careers/applications/${a.id}`, {
      status: 'shortlisted',
      notes: 'Call on Monday',
    });
    expect(upd.body).toMatchObject({ status: 'shortlisted', notes: 'Call on Monday' });
    expect(await lastAudit('careers.application_update', a.id)).toBeTruthy();
    const one = await hr.c.get(`${A}/admin/careers/applications/${a.id}`);
    expect(one.body.status).toBe('shortlisted');
    const filtered = await hr.c.get(`${A}/admin/careers/applications?status=new`);
    expect(filtered.body.items.find((x) => x.id === a.id)).toBeUndefined();
  });

  it('keeps applications: an opening with any can’t be deleted', async () => {
    const res = await editor.c.del(`${A}/admin/careers/${job.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('HAS_APPLICATIONS');
  });

  it('sends applicants elsewhere when the on-site form is off', async () => {
    const other = (
      await editor.c.post(`${A}/admin/careers`, {
        ...ROLE,
        title: 'Rider',
        applyOnSite: false,
        applyUrl: 'https://forms.example.com/rider',
      })
    ).body;
    expect(other.applyOnSite).toBe(false);
    const res = await visitor.post(`${A}/careers/${other.slug}/apply`, APPLY);
    expect(res.status).toBe(409);
  });
});
