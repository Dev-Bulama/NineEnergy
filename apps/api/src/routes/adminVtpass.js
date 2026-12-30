import express from 'express';
import { z } from 'zod';
import { HttpError } from '../lib/errors.js';
import { parseJson } from '../lib/json.js';
import { requireStaff, requirePermission } from '../middleware/auth.js';
import { describeIntegration, saveIntegration, getIntegration } from '../integrations/store.js';
import { vtpass, BASE_URLS, resolveBaseUrl } from '../vtpass/client.js';
import { audit } from '../auth/audit.js';
import { previewCatalogue, confirmCatalogueImport } from '../catalogue/importer.js';
import { loadRules, imageUrl } from '../catalogue/service.js';
import { saveLogo, removeLogo } from '../content/images.js';
import { unitPrice } from '../catalogue/pricing.js';
import {
  previewTransactionsFile,
  confirmTransactionsFile,
  requeryImport,
  snapshotBalance,
  reconciliation,
  reconcileAction,
  decideRefund,
  listRefundRequests,
  overview,
  IMPORT_FIELDS,
} from '../vtpass/reconcile.js';

const integrationSchema = z.object({
  enabled: z.boolean(),
  mode: z.enum(['test', 'live']),
  secrets: z
    .object({
      apiKey: z.string().trim().max(200).optional(),
      publicKey: z.string().trim().max(200).optional(),
      secretKey: z.string().trim().max(200).optional(),
    })
    .default({}),
  public: z.object({
    preset: z.enum(['sandbox', 'live', 'live_api_service', 'custom']),
    baseUrl: z.string().url().max(200).optional(),
  }),
});

const ruleSchema = z.object({
  name: z.string().trim().min(2).max(120),
  kind: z.enum(['markup', 'discount', 'fee']),
  scope: z.enum(['global', 'category', 'service', 'variation']),
  scopeId: z.number().int().positive().nullable().optional(),
  tier: z.enum(['customer', 'agent', 'reseller']).nullable().optional(),
  valueType: z.enum(['percent', 'flat']),
  value: z.number().int().min(0).max(100_000_000),
  cap: z.number().int().positive().nullable().optional(),
  startsAt: z.coerce.date().nullable().optional(),
  endsAt: z.coerce.date().nullable().optional(),
  isActive: z.boolean().default(true),
});

/** This server's public IP address as the internet sees it (for VTpass's IP whitelist). */
async function publicIp() {
  try {
    const r = await fetch('https://api.ipify.org?format=json', {
      signal: AbortSignal.timeout(5000),
    });
    const j = await r.json();
    return /^[\d.:a-f]+$/i.test(j?.ip || '') ? j.ip : null;
  } catch {
    return null;
  }
}

/** VTpass connection, catalogue, pricing, import and reconciliation (admin). */
export function adminVtpassRouter({ db }) {
  const r = express.Router();
  const staff = requireStaff({ db });
  const vt = [staff, requirePermission('vtpass.manage')];
  const keys = [staff, requirePermission('integrations.manage')];
  const cat = [staff, requirePermission('catalogue.manage')];

  // ── Connection ──
  r.get('/admin/integrations/vtpass', ...vt, async (_req, res) => {
    const d = await describeIntegration(db, 'vtpass');
    res
      .set('Cache-Control', 'no-store')
      .json({ ...d, baseUrl: resolveBaseUrl(d.public), presets: BASE_URLS });
  });

  r.put('/admin/integrations/vtpass', ...keys, async (req, res) => {
    const body = integrationSchema.parse(req.body);
    if (body.public.preset === 'custom' && !body.public.baseUrl)
      throw new HttpError(422, 'VALIDATION_ERROR', 'Enter the base URL.', {
        fields: { baseUrl: 'Required for a custom URL' },
      });
    await saveIntegration(db, 'vtpass', body, req.user.id);
    await audit(db, req, {
      action: 'integration.update',
      entityType: 'integration',
      entityId: 'vtpass',
      after: { enabled: body.enabled, mode: body.mode, preset: body.public.preset },
    });
    const d = await describeIntegration(db, 'vtpass');
    res.json({ ...d, baseUrl: resolveBaseUrl(d.public) });
  });

  /** Test with saved keys, or with keys typed in the form (blank fields fall back to saved). */
  r.post('/admin/integrations/vtpass/test', ...keys, async (req, res) => {
    const body = integrationSchema.partial().parse(req.body || {});
    const saved = await getIntegration(db, 'vtpass');
    const cfg = {
      enabled: true,
      mode: body.mode || saved.mode,
      secrets: {
        ...saved.secrets,
        ...Object.fromEntries(Object.entries(body.secrets || {}).filter(([, v]) => v)),
      },
      public: body.public || saved.public,
    };
    const started = Date.now();
    const logTest = (ok) =>
      audit(db, req, {
        action: 'integration.test',
        entityType: 'integration',
        entityId: 'vtpass',
        after: { ok, latencyMs: Date.now() - started },
      });
    try {
      const client = await vtpass(db, cfg);
      const [balance, categories] = await Promise.all([client.balance(), client.categories()]);
      await logTest(true);
      res.json({
        ok: true,
        balance,
        categories: categories.length,
        latencyMs: Date.now() - started,
        baseUrl: client.baseUrl,
      });
    } catch (err) {
      await logTest(false);
      // VTpass whitelists the server's IP: say which one, so the admin can send it to them.
      const serverIp = err.details?.providerCode === '027' ? await publicIp() : null;
      res.json({
        ok: false,
        message:
          (err.code === 'PROVIDER_AUTH'
            ? 'VTpass rejected these keys. Check them, and that the environment matches (live keys need a Live option).'
            : err.code === 'PROVIDER_NO_RESPONSE'
              ? 'VTpass didn’t respond.'
              : err.message) + (serverIp ? ` This server’s IP address is ${serverIp}.` : ''),
        serverIp,
        latencyMs: Date.now() - started,
      });
    }
  });

  r.get('/admin/vtpass/overview', ...vt, async (req, res) => {
    res
      .set('Cache-Control', 'no-store')
      .json(await overview(db, { refresh: req.query.refresh === '1' }));
  });

  // ── Catalogue ──
  r.post('/admin/vtpass/catalogue/preview', ...cat, async (req, res) => {
    const out = await previewCatalogue(db, req.user.id);
    await audit(db, req, {
      action: 'vtpass.catalogue.preview',
      entityType: 'vtpass_import_run',
      entityId: out.runId,
    });
    res.json(out);
  });
  r.post('/admin/vtpass/catalogue/:runId/confirm', ...cat, async (req, res) => {
    const { activateNew } = z
      .object({ activateNew: z.boolean().default(false) })
      .parse(req.body || {});
    const counts = await confirmCatalogueImport(db, Number(req.params.runId), {
      activateNew,
      userId: req.user.id,
    });
    await audit(db, req, {
      action: 'catalogue.import',
      entityType: 'vtpass_import_run',
      entityId: req.params.runId,
      after: counts,
    });
    res.json({ counts });
  });

  r.get('/admin/catalogue', ...cat, async (_req, res) => {
    const [cats, services, variations, rules] = await Promise.all([
      db('service_categories').orderBy('sort'),
      db('services').orderBy(['category_id', 'sort', 'name']),
      db('service_variations').orderBy(['service_id', 'sort', 'id']),
      loadRules(db),
    ]);
    res.set('Cache-Control', 'no-store').json({
      categories: cats.map((c) => ({
        id: c.id,
        slug: c.slug,
        name: c.name,
        isActive: Boolean(c.is_active),
        services: services
          .filter((s) => s.category_id === c.id)
          .map((s) => ({
            id: s.id,
            code: s.code,
            name: s.name,
            shortName: s.short_name,
            image: imageUrl(s),
            customLogo: Boolean(s.logo_path),
            isActive: Boolean(s.is_active),
            upstreamMissing: Boolean(s.upstream_missing),
            productType: s.product_type,
            minAmount: Number(s.min_amount),
            maxAmount: Number(s.max_amount),
            syncedAt: s.synced_at,
            variations: variations
              .filter((v) => v.service_id === s.id)
              .map((v) => ({
                id: v.id,
                code: v.code,
                name: v.name,
                cost: v.cost_price == null ? null : Number(v.cost_price),
                override: v.price_override == null ? null : Number(v.price_override),
                price: unitPrice(v, rules, {
                  categoryId: c.id,
                  serviceId: s.id,
                  variationId: v.id,
                }),
                isActive: Boolean(v.is_active),
                upstreamMissing: Boolean(v.upstream_missing),
              })),
          })),
      })),
    });
  });

  r.patch('/admin/services/:id', ...cat, async (req, res) => {
    const body = z
      .object({
        isActive: z.boolean().optional(),
        isFeatured: z.boolean().optional(),
        sort: z.number().int().min(0).max(9999).optional(),
      })
      .parse(req.body);
    const s = await db('services')
      .where({ id: Number(req.params.id) })
      .first();
    if (!s) throw new HttpError(404, 'NOT_FOUND', 'Service not found.');
    if (body.isActive && s.upstream_missing)
      throw new HttpError(409, 'UPSTREAM_MISSING', 'VTpass no longer lists this service.');
    if (body.isActive && !(await db('service_fields').where({ service_id: s.id }).first()))
      throw new HttpError(409, 'NOT_CONFIGURED', 'Set up this service’s form fields first.');
    const patch = {
      ...(body.isActive !== undefined && { is_active: body.isActive }),
      ...(body.isFeatured !== undefined && { is_featured: body.isFeatured }),
      ...(body.sort !== undefined && { sort: body.sort }),
    };
    await db('services').where({ id: s.id }).update(patch);
    await audit(db, req, {
      action: 'catalogue.service_update',
      entityType: 'service',
      entityId: s.code,
      before: { is_active: Boolean(s.is_active) },
      after: patch,
    });
    res.json({ ok: true });
  });

  /** Replace a service's logo with one an admin uploads (kept across catalogue imports). */
  r.put('/admin/services/:id/logo', ...cat, async (req, res) => {
    const { image } = z.object({ image: z.string().max(3_000_000) }).parse(req.body);
    const s = await db('services')
      .where({ id: Number(req.params.id) })
      .first();
    if (!s) throw new HttpError(404, 'NOT_FOUND', 'Service not found.');
    const key = await saveLogo(image, 'services');
    await db('services').where({ id: s.id }).update({ logo_path: key });
    await removeLogo(s.logo_path);
    await audit(db, req, {
      action: 'catalogue.service_logo',
      entityType: 'service',
      entityId: s.code,
      before: { logo: s.logo_path },
      after: { logo: key },
    });
    res.json({ image: `/media/${key}` });
  });

  /** Go back to the logo VTpass publishes. */
  r.delete('/admin/services/:id/logo', ...cat, async (req, res) => {
    const s = await db('services')
      .where({ id: Number(req.params.id) })
      .first();
    if (!s) throw new HttpError(404, 'NOT_FOUND', 'Service not found.');
    await db('services').where({ id: s.id }).update({ logo_path: null });
    await removeLogo(s.logo_path);
    await audit(db, req, {
      action: 'catalogue.service_logo',
      entityType: 'service',
      entityId: s.code,
      before: { logo: s.logo_path },
      after: { logo: null },
    });
    res.json({ image: s.image_path ? `/media/${s.image_path}` : null });
  });

  r.patch(
    '/admin/variations/:id',
    [staff, requirePermission('pricing.manage')],
    async (req, res) => {
      const body = z
        .object({
          isActive: z.boolean().optional(),
          priceOverride: z.number().int().positive().nullable().optional(),
        })
        .parse(req.body);
      const v = await db('service_variations')
        .where({ id: Number(req.params.id) })
        .first();
      if (!v) throw new HttpError(404, 'NOT_FOUND', 'Variation not found.');
      const patch = {
        ...(body.isActive !== undefined && { is_active: body.isActive }),
        ...(body.priceOverride !== undefined && { price_override: body.priceOverride }),
      };
      await db('service_variations').where({ id: v.id }).update(patch);
      await audit(db, req, {
        action: 'pricing.variation_update',
        entityType: 'variation',
        entityId: v.id,
        before: { price_override: v.price_override, is_active: Boolean(v.is_active) },
        after: patch,
      });
      res.json({ ok: true });
    },
  );

  // ── Pricing rules ──
  const pricing = [staff, requirePermission('pricing.manage')];
  const ruleRow = (b) => ({
    name: b.name,
    kind: b.kind,
    scope: b.scope,
    scope_id: b.scope === 'global' ? null : b.scopeId,
    tier: b.tier || null,
    value_type: b.valueType,
    value: b.value,
    cap: b.cap ?? null,
    starts_at: b.startsAt || null,
    ends_at: b.endsAt || null,
    is_active: b.isActive,
  });
  r.get('/admin/pricing-rules', ...pricing, async (_req, res) =>
    res.json({ items: await db('pricing_rules').orderBy('id', 'desc') }),
  );
  r.post('/admin/pricing-rules', ...pricing, async (req, res) => {
    const b = ruleSchema.parse(req.body);
    if (b.scope !== 'global' && !b.scopeId)
      throw new HttpError(422, 'VALIDATION_ERROR', 'Choose what this rule applies to.', {
        fields: { scopeId: 'Required' },
      });
    if (b.valueType === 'percent' && b.value > 10_000)
      throw new HttpError(422, 'VALIDATION_ERROR', 'A percentage can’t exceed 100%.', {
        fields: { value: 'Max 100%' },
      });
    const [id] = await db('pricing_rules').insert({ ...ruleRow(b), created_by: req.user.id });
    await audit(db, req, {
      action: 'pricing.rule_create',
      entityType: 'pricing_rule',
      entityId: id,
      after: b,
    });
    res.status(201).json({ rule: await db('pricing_rules').where({ id }).first() });
  });
  r.put('/admin/pricing-rules/:id', ...pricing, async (req, res) => {
    const b = ruleSchema.parse(req.body);
    const before = await db('pricing_rules')
      .where({ id: Number(req.params.id) })
      .first();
    if (!before) throw new HttpError(404, 'NOT_FOUND', 'Rule not found.');
    await db('pricing_rules').where({ id: before.id }).update(ruleRow(b));
    await audit(db, req, {
      action: 'pricing.rule_update',
      entityType: 'pricing_rule',
      entityId: before.id,
      before,
      after: b,
    });
    res.json({ rule: await db('pricing_rules').where({ id: before.id }).first() });
  });

  // ── Transactions import ──
  r.post('/admin/vtpass/imports/file', ...vt, async (req, res) => {
    const body = z
      .object({
        fileName: z.string().min(1).max(200),
        contentBase64: z.string().min(1).max(14_000_000),
        mapping: z.record(z.string(), z.number().int().min(0)).optional(),
      })
      .parse(req.body);
    const out = await previewTransactionsFile(db, body, req.user.id);
    await audit(db, req, {
      action: 'vtpass.import.upload',
      entityType: 'vtpass_import_run',
      entityId: out.runId,
      after: { fileName: body.fileName },
    });
    res.json(out);
  });
  r.post('/admin/vtpass/imports/:runId/confirm', ...vt, async (req, res) => {
    const { mapping } = z
      .object({
        mapping: z.partialRecord(z.enum(Object.keys(IMPORT_FIELDS)), z.number().int().min(0)),
      })
      .parse(req.body);
    const out = await confirmTransactionsFile(
      db,
      Number(req.params.runId),
      { mapping },
      req.user.id,
    );
    await audit(db, req, {
      action: 'vtpass.import_file',
      entityType: 'vtpass_import_run',
      entityId: req.params.runId,
      after: out.counts,
    });
    res.json(out);
  });
  r.post('/admin/vtpass/imports/requery', ...vt, async (req, res) => {
    const body = z
      .object({
        requestIds: z.array(z.string().trim().min(12).max(60)).max(500).default([]),
        ours: z.boolean().default(false),
      })
      .parse(req.body);
    const out = await requeryImport(db, body, req.user.id);
    await audit(db, req, {
      action: 'vtpass.import_requery',
      entityType: 'vtpass_import_run',
      entityId: out.runId,
      after: out.counts,
    });
    res.json(out);
  });
  r.post('/admin/vtpass/balance/snapshot', ...vt, async (req, res) => {
    const balance = await snapshotBalance(db, 'import');
    await audit(db, req, { action: 'vtpass.balance.snapshot', after: { balance } });
    res.json({ balance });
  });
  r.get('/admin/vtpass/imports', ...vt, async (_req, res) => {
    const rows = await db('vtpass_import_runs as r')
      .leftJoin('users as u', 'u.id', 'r.created_by')
      .orderBy('r.id', 'desc')
      .limit(50)
      .select(
        'r.id',
        'r.kind',
        'r.status',
        'r.file_name',
        'r.counts',
        'r.errors',
        'r.started_at',
        'r.finished_at',
        'u.email as by',
      );
    res.json({
      items: rows.map((x) => ({
        ...x,
        counts: parseJson(x.counts, {}),
        errors: parseJson(x.errors, []).slice(0, 20),
      })),
    });
  });

  // ── Reconciliation ──
  r.get('/admin/vtpass/reconciliation', ...vt, async (req, res) => {
    const q = z
      .object({
        tab: z.enum(['matched', 'mismatch', 'vtpass_only', 'platform_only']).default('mismatch'),
        page: z.coerce.number().int().min(1).default(1),
        includeResolved: z.enum(['0', '1']).default('0'),
      })
      .parse(req.query);
    res
      .set('Cache-Control', 'no-store')
      .json(await reconciliation(db, { ...q, includeResolved: q.includeResolved === '1' }));
  });
  r.post(
    '/admin/vtpass/reconciliation/action',
    [staff, requirePermission('transactions.manage')],
    async (req, res) => {
      const body = z
        .object({
          kind: z.enum(['requery', 'resolve', 'refund', 'attach']),
          vtpassId: z.coerce.number().int().positive().optional(),
          transactionId: z.coerce.number().int().positive().optional(),
          note: z.string().trim().max(255).optional(),
          // The customer's account ID or email address.
          userId: z.string().trim().max(190).optional(),
        })
        .refine((b) => b.vtpassId || b.transactionId, 'Choose a row')
        .parse(req.body);
      const out = await reconcileAction(db, body, req.user);
      if (out.refundRequest)
        await audit(db, req, {
          action: 'reconciliation.refund_request',
          entityType: 'refund_request',
          entityId: out.refundRequest.id,
          after: {
            transactionId: out.refundRequest.transaction_id,
            amount: Number(out.refundRequest.amount),
            note: body.note,
          },
        });
      else
        await audit(db, req, {
          action: `reconciliation.${body.kind}`,
          entityType: body.vtpassId ? 'vtpass_transaction' : 'transaction',
          entityId: body.vtpassId || body.transactionId,
          after: { note: body.note, userId: body.userId },
        });
      res.status(out.refundRequest ? 201 : 200).json(out);
    },
  );

  // Maker-checker: anyone with transactions.manage can see the queue (and requests
  // refunds above); only refunds.approve can decide, and never on their own request.
  r.get(
    '/admin/vtpass/refund-requests',
    [staff, requirePermission('transactions.manage')],
    async (req, res) => {
      const q = z
        .object({
          status: z.enum(['pending', 'approved', 'rejected', 'all']).default('pending'),
          page: z.coerce.number().int().min(1).default(1),
          perPage: z.coerce.number().int().min(1).max(100).default(25),
        })
        .parse(req.query);
      res.set('Cache-Control', 'no-store').json(await listRefundRequests(db, q));
    },
  );
  for (const [verb, approve] of [
    ['approve', true],
    ['reject', false],
  ]) {
    r.post(
      `/admin/vtpass/refund-requests/:id/${verb}`,
      [staff, requirePermission('refunds.approve')],
      async (req, res) => {
        const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
        const { note } = z
          .object({ note: z.string().trim().max(255).optional() })
          .parse(req.body || {});
        if (!approve && !note)
          throw new HttpError(422, 'VALIDATION_ERROR', 'Say why you are rejecting this refund.', {
            fields: { note: 'Required when rejecting' },
          });
        const out = await decideRefund(db, id, { approve, note }, req.user);
        await audit(db, req, {
          action: `reconciliation.refund_${verb}`,
          entityType: 'refund_request',
          entityId: id,
          after: {
            transactionId: out.refundRequest.transaction_id,
            amount: Number(out.refundRequest.amount),
            transactionStatus: out.transaction.status,
            note,
          },
        });
        res.json(out);
      },
    );
  }

  return r;
}
