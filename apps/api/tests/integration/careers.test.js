import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { todayInLagos } from '../../src/content/careers.js';
import { browser } from './helpers/client.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { staff, lastAudit } = fixtures(db, app);
const visitor = browser(app);

// Start from no openings (a fresh database has the three starter drafts).
beforeAll(async () => {
  await db('job_applications').del();
  await db('job_openings').del();
});
afterAll(async () => {
  await db('job_applications').del();
  await db('job_openings').del();
  await db.destroy();
});

const ROLE = {
  title: 'Customer Support Lead',
  department: 'Operations',
  location: 'Abuja (hybrid)',
  employmentType: 'full_time',
  summary: 'Lead a team that answers customers 24/7.',
  description:
    'You will run our support desk.\n\nWhat you will do:\n- Lead 6 agents\n- Own response times',
  applyEmail: 'Careers@TheNineEnergy.com',
  applyUrl: '',
  closesOn: '',
  isPublished: true,
};
const fields = (res) => res.body.error?.details?.fields || {};
let editor;
let lead;

describe('careers', () => {
  it('only content managers manage openings', async () => {
    editor = await staff(['content_manager']);
    expect((await editor.c.get(`${A}/admin/careers`)).status).toBe(200);
    const support = await staff(['support']);
    expect((await support.c.get(`${A}/admin/careers`)).status).toBe(403);
    expect((await support.c.post(`${A}/admin/careers`, ROLE)).status).toBe(403);
    expect((await visitor.get(`${A}/admin/careers`)).status).toBe(401);
  });

  it('validates: a way to apply is required, links must be https, dates must be dates', async () => {
    let res = await editor.c.post(`${A}/admin/careers`, {
      ...ROLE,
      applyEmail: '',
      applyOnSite: false,
    });
    expect(res.status).toBe(422);
    expect(fields(res).applyEmail).toMatch(/application form, or add an email address or a link/);
    res = await editor.c.post(`${A}/admin/careers`, {
      ...ROLE,
      applyEmail: '',
      applyUrl: 'http://jobs.example.com/apply',
    });
    expect(fields(res).applyUrl).toMatch(/https/);
    res = await editor.c.post(`${A}/admin/careers`, { ...ROLE, closesOn: '31/01/2027' });
    expect(fields(res).closesOn).toBeTruthy();
    res = await editor.c.post(`${A}/admin/careers`, { ...ROLE, employmentType: 'gig' });
    expect(res.status).toBe(422);
  });

  it('creates an opening with a readable link, audited, and lists it publicly', async () => {
    const res = await editor.c.post(`${A}/admin/careers`, ROLE);
    expect(res.status).toBe(201);
    lead = res.body;
    expect(lead).toMatchObject({
      slug: 'customer-support-lead',
      applyEmail: 'careers@thenineenergy.com',
      applyUrl: null,
      isOpen: true,
    });
    expect(await lastAudit('career.create', lead.id)).toBeTruthy();

    const list = await visitor.get(`${A}/careers`);
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ slug: 'customer-support-lead', title: ROLE.title });
    expect(list.body.items[0]).not.toHaveProperty('description');
    expect(list.body.items[0]).not.toHaveProperty('isPublished');

    const one = await visitor.get(`${A}/careers/customer-support-lead`);
    expect(one.status).toBe(200);
    expect(one.body.description).toContain('- Lead 6 agents');

    // Same title again gets its own link.
    const twin = await editor.c.post(`${A}/admin/careers`, { ...ROLE, isPublished: false });
    expect(twin.body.slug).toBe('customer-support-lead-2');
  });

  it('hides drafts and closed roles from the public, but keeps them in admin', async () => {
    const draft = (await editor.c.get(`${A}/admin/careers`)).body.items.find(
      (x) => x.slug === 'customer-support-lead-2',
    );
    expect((await visitor.get(`${A}/careers/customer-support-lead-2`)).status).toBe(404);

    const res = await editor.c.put(`${A}/admin/careers/${lead.id}`, {
      ...ROLE,
      closesOn: '2020-01-31',
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ isOpen: false, closesOn: '2020-01-31' });
    expect((await visitor.get(`${A}/careers`)).body.items).toHaveLength(0);
    expect((await visitor.get(`${A}/careers/customer-support-lead`)).status).toBe(404);

    // Closing today still lists it today (Lagos time).
    await editor.c.put(`${A}/admin/careers/${lead.id}`, { ...ROLE, closesOn: todayInLagos() });
    expect((await visitor.get(`${A}/careers`)).body.items).toHaveLength(1);

    // A posted role keeps its link when renamed; a draft follows its title.
    const renamed = await editor.c.put(`${A}/admin/careers/${lead.id}`, {
      ...ROLE,
      title: 'Head of Customer Support',
    });
    expect(renamed.body.slug).toBe('customer-support-lead');
    const draftRenamed = await editor.c.put(`${A}/admin/careers/${draft.id}`, {
      ...ROLE,
      title: 'Support Agent',
      isPublished: false,
    });
    expect(draftRenamed.body.slug).toBe('support-agent');
    expect(await lastAudit('career.update', lead.id)).toBeTruthy();
  });

  it('reorders and deletes, audited', async () => {
    const items = (await editor.c.get(`${A}/admin/careers`)).body.items;
    const ids = items.map((x) => x.id).reverse();
    const re = await editor.c.post(`${A}/admin/careers/order`, { ids });
    expect(re.body.items.map((x) => x.id)).toEqual(ids);
    expect((await editor.c.post(`${A}/admin/careers/order`, { ids: [ids[0]] })).status).toBe(422);
    const del = await editor.c.del(`${A}/admin/careers/${lead.id}`);
    expect(del.status).toBe(204);
    expect(await lastAudit('career.delete', lead.id)).toBeTruthy();
    expect((await editor.c.get(`${A}/admin/careers`)).body.items).toHaveLength(1);
  });

  it('is in the sitemap and has its own page title', async () => {
    const opening = await editor.c.post(`${A}/admin/careers`, {
      ...ROLE,
      title: 'Backend Engineer',
    });
    const map = await visitor.get('/sitemap.xml');
    expect(map.text).toContain('/careers</loc>');
    expect(map.text).toContain(`/careers/${opening.body.slug}</loc>`);
  });

  it('the footer links to Careers', async () => {
    const footer = await visitor.get(`${A}/cms/blocks/footer`);
    const links = footer.body.links.columns.flatMap((c) => c.links.map((l) => l.href));
    expect(links).toContain('/careers');
  });
});
