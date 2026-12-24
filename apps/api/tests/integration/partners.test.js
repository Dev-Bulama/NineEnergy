import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import {
  MEDIA_DIR,
  previewCatalogue,
  confirmCatalogueImport,
} from '../../src/catalogue/importer.js';
import { startMockVtpass } from '../mocks/vtpass.js';
import { browser } from './helpers/client.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { staff, lastAudit } = fixtures(db, app);
const visitor = browser(app);
let vt;

// A transparent 600 × 200 PNG with a coloured box, as an admin would upload.
const logo = async (color = '#e63946') =>
  (
    await sharp({
      create: { width: 600, height: 200, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .composite([
        {
          input: await sharp({
            create: { width: 400, height: 120, channels: 4, background: color },
          })
            .png()
            .toBuffer(),
          left: 100,
          top: 40,
        },
      ])
      .png()
      .toBuffer()
  ).toString('base64');
const onDisk = (url) => fs.existsSync(path.join(MEDIA_DIR, url.replace(/^\/media\//, '')));

beforeAll(async () => {
  vt = await startMockVtpass({ port: 4197 });
  const { runId } = await previewCatalogue(db, null);
  await confirmCatalogueImport(db, runId, { activateNew: true, userId: null });
  await db('partners').del();
});
afterAll(async () => {
  await db('partners').del();
  await db('services').update({ logo_path: null });
  await vt.close();
  await db.destroy();
});

describe('partner logos', () => {
  let editor;
  let first;
  let second;

  it('only content managers manage them; anyone can see the active ones', async () => {
    editor = await staff(['content_manager']);
    const support = await staff(['support']);
    expect((await support.c.get(`${A}/admin/partners`)).status).toBe(403);
    expect((await visitor.get(`${A}/admin/partners`)).status).toBe(401);
    const res = await visitor.get(`${A}/partners`);
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([]);
  });

  it('adds partners with a logo, scaled down and kept transparent', async () => {
    let res = await editor.c.post(`${A}/admin/partners`, { name: 'Ikeja Electric', url: '' });
    expect(res.status).toBe(422);
    expect(res.body.error.details.fields.logo).toBeTruthy();
    res = await editor.c.post(`${A}/admin/partners`, {
      name: 'Ikeja Electric',
      url: 'http://ikejaelectric.com',
      logo: await logo(),
    });
    expect(res.status).toBe(422);
    expect(res.body.error.details.fields.url).toMatch(/https/);
    res = await editor.c.post(`${A}/admin/partners`, {
      name: 'Ikeja Electric',
      url: 'https://ikejaelectric.com',
      logo: await logo(),
    });
    expect(res.status).toBe(201);
    first = res.body;
    expect(first.logo).toMatch(/^\/media\/partners\/[0-9a-f-]{36}\.png$/);
    const meta = await sharp(path.join(MEDIA_DIR, first.logo.slice(7))).metadata();
    expect(meta.width).toBe(480);
    expect(meta.hasAlpha).toBe(true);
    expect((await lastAudit('partner.create')).entity_id).toBe(String(first.id));

    res = await editor.c.post(`${A}/admin/partners`, {
      name: 'VTpass',
      logo: await logo('#1d3557'),
    });
    second = res.body;
    res = await editor.c.post(`${A}/admin/partners`, {
      name: 'Not an image',
      logo: Buffer.from('hello').toString('base64'),
    });
    expect(res.status).toBe(422);
  });

  it('reorders, hides, replaces the logo and deletes', async () => {
    let res = await editor.c.put(`${A}/admin/partners-order`, { ids: [second.id, first.id] });
    expect(res.body.items.map((p) => p.name)).toEqual(['VTpass', 'Ikeja Electric']);
    res = await visitor.get(`${A}/partners`);
    expect(res.body.items.map((p) => p.name)).toEqual(['VTpass', 'Ikeja Electric']);
    expect(res.headers['cache-control']).toMatch(/public/);

    res = await editor.c.put(`${A}/admin/partners/${second.id}`, {
      name: 'VTpass',
      isActive: false,
      logo: await logo('#2a9d8f'),
    });
    expect(res.status).toBe(200);
    expect(res.body.logo).not.toBe(second.logo);
    expect(onDisk(second.logo)).toBe(false); // the old file is removed
    expect(onDisk(res.body.logo)).toBe(true);
    res = await visitor.get(`${A}/partners`);
    expect(res.body.items.map((p) => p.name)).toEqual(['Ikeja Electric']);

    res = await editor.c.del(`${A}/admin/partners/${first.id}`);
    expect(res.status).toBe(200);
    expect(onDisk(first.logo)).toBe(false);
    expect((await lastAudit('partner.delete')).entity_id).toBe(String(first.id));
  });
});

describe('service logos', () => {
  it('an uploaded logo replaces the VTpass one everywhere, survives a re-import, and can be undone', async () => {
    const admin = await staff(['super_admin']);
    const mtn = await db('services').where({ code: 'mtn' }).first();
    expect(
      (
        await (
          await staff(['support'])
        ).c.put(`${A}/admin/services/${mtn.id}/logo`, { image: await logo() })
      ).status,
    ).toBe(403);

    let res = await admin.c.put(`${A}/admin/services/${mtn.id}/logo`, {
      image: await logo('#ffcc00'),
    });
    expect(res.status).toBe(200);
    const uploaded = res.body.image;
    expect(uploaded).toMatch(/^\/media\/services\/[0-9a-f-]{36}\.png$/);
    const meta = await sharp(path.join(MEDIA_DIR, uploaded.slice(7))).metadata();
    expect(meta.width).toBeLessThanOrEqual(256);

    res = await visitor.get(`${A}/catalogue/mtn`);
    expect(res.body.service?.image ?? res.body.image).toBe(uploaded);
    res = await admin.c.get(`${A}/admin/catalogue`);
    const listed = res.body.categories.flatMap((c) => c.services).find((s) => s.code === 'mtn');
    expect(listed).toMatchObject({ image: uploaded, customLogo: true });

    const { runId } = await previewCatalogue(db, null);
    await confirmCatalogueImport(db, runId, { activateNew: false, userId: null });
    expect((await db('services').where({ id: mtn.id }).first()).logo_path).toBe(uploaded.slice(7));

    res = await admin.c.del(`${A}/admin/services/${mtn.id}/logo`);
    expect(res.status).toBe(200);
    expect(onDisk(uploaded)).toBe(false);
    expect((await lastAudit('catalogue.service_logo')).entity_id).toBe('mtn');
  });
});
