import express from 'express';
import { z } from 'zod';
import { requireStaff, requirePermission } from '../middleware/auth.js';
import { sendCsv } from '../lib/csv.js';
import { audit } from '../auth/audit.js';
import { listSettings, updateSetting } from '../admin/settings.js';
import { listIntegrations, updateIntegration, testIntegration } from '../admin/integrations.js';
import {
  listRoles,
  createRole,
  updateRole,
  deleteRole,
  listStaff,
  setStaffRoles,
} from '../admin/roles.js';
import { listAudit, auditEntry, exportAudit, systemHealth, runJobNow } from '../admin/system.js';
import {
  EXPORT_HEADER,
  exportAdmins,
  inviteAdmin,
  listAdmins,
  removeAdmin,
  resendInvite,
  updateAdmin,
} from '../admin/admins.js';

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const id = z.coerce.number().int().positive();
const permKeys = z.array(z.string().regex(/^[a-z.]{3,60}$/)).max(60);
const auditFilters = z.object({
  q: z.string().trim().max(80).optional(),
  action: z
    .string()
    .regex(/^[a-z_.]{2,60}$/)
    .optional(),
  entityType: z
    .string()
    .regex(/^[a-z_]{2,40}$/)
    .optional(),
  entityId: z.string().max(64).optional(),
  actor: z
    .string()
    .regex(/^(system|[0-9a-f-]{36})$/)
    .optional(),
  from: ymd.optional(),
  to: ymd.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(10).max(100).default(50),
});

/** Admin › Settings (platform settings, integrations, roles & staff) and Audit & system. */
export function adminSystemRouter({ db }) {
  const r = express.Router();
  r.use('/admin', requireStaff({ db }));
  const settings = requirePermission('settings.manage');
  const keys = requirePermission('integrations.manage');
  const roles = requirePermission('roles.manage');
  const auditRead = requirePermission('audit.read');
  const noStore = (res) => res.set('Cache-Control', 'no-store');

  // ── Settings ──
  r.get('/admin/settings', settings, async (_req, res) => {
    noStore(res).json(await listSettings(db));
  });
  r.put('/admin/settings/:key', settings, async (req, res) => {
    const body = z
      .object({ value: z.unknown(), reason: z.string().trim().max(255).optional() })
      .parse(req.body);
    res.json(await updateSetting(db, req, String(req.params.key).slice(0, 60), body));
  });

  // ── Integrations ──
  r.get('/admin/integrations', keys, async (_req, res) => {
    noStore(res).json(await listIntegrations(db));
  });
  r.put('/admin/integrations/:provider', keys, async (req, res) => {
    const body = z
      .object({
        enabled: z.boolean(),
        mode: z.enum(['test', 'live']).default('live'),
        secrets: z.record(z.string(), z.string().max(8000)).default({}),
        public: z.record(z.string(), z.string().max(300)).default({}),
      })
      .parse(req.body);
    res.json(await updateIntegration(db, req, req.params.provider, body));
  });
  r.post('/admin/integrations/:provider/test', keys, async (req, res) => {
    res.json(await testIntegration(db, req, req.params.provider));
  });

  // ── Roles & staff ──
  r.get('/admin/roles', roles, async (_req, res) => {
    noStore(res).json(await listRoles(db));
  });
  r.post('/admin/roles', roles, async (req, res) => {
    const body = z
      .object({
        name: z
          .string()
          .trim()
          .regex(/^[a-z][a-z0-9_]{2,39}$/, 'Lower-case letters, numbers and underscores'),
        label: z.string().trim().min(2).max(100),
        description: z.string().trim().max(255).optional(),
        permissions: permKeys.min(1, 'Pick at least one permission'),
      })
      .parse(req.body);
    res.status(201).json(await createRole(db, req, body));
  });
  r.patch('/admin/roles/:id', roles, async (req, res) => {
    const body = z
      .object({
        label: z.string().trim().min(2).max(100).optional(),
        description: z.string().trim().max(255).optional(),
        permissions: permKeys.optional(),
      })
      .strict()
      .parse(req.body);
    res.json(await updateRole(db, req, id.parse(req.params.id), body));
  });
  r.delete('/admin/roles/:id', roles, async (req, res) => {
    await deleteRole(db, req, id.parse(req.params.id));
    res.status(204).end();
  });
  r.get('/admin/staff', roles, async (_req, res) => {
    noStore(res).json(await listStaff(db));
  });
  r.put('/admin/staff', roles, async (req, res) => {
    const body = z
      .object({
        userId: z.string().uuid().optional(),
        email: z.string().trim().email().optional(),
        roles: z.array(z.string().regex(/^[a-z][a-z0-9_]{1,39}$/)).max(10),
      })
      .refine((b) => b.userId || b.email, { message: 'Enter an email', path: ['email'] })
      .parse(req.body);
    res.json(await setStaffRoles(db, req, body));
  });

  // ── Admin management ──
  const adminId = (req) => z.uuid().parse(req.params.id);
  r.get('/admin/admins', roles, async (_req, res) => {
    noStore(res).json(await listAdmins(db));
  });
  r.get('/admin/admins/export.csv', roles, async (req, res) => {
    const rows = await exportAdmins(db);
    await audit(db, req, {
      action: 'staff.export',
      entityType: 'user',
      after: { rows: rows.length },
    });
    sendCsv(res, `admins-${new Date().toISOString().slice(0, 10)}.csv`, EXPORT_HEADER, rows);
  });
  r.post('/admin/admins', roles, async (req, res) => {
    res.status(201).json(await inviteAdmin(db, req, req.body || {}));
  });
  r.patch('/admin/admins/:id', roles, async (req, res) => {
    res.json(await updateAdmin(db, req, adminId(req), req.body || {}));
  });
  r.delete('/admin/admins/:id', roles, async (req, res) => {
    await removeAdmin(db, req, adminId(req));
    res.status(204).end();
  });
  r.post('/admin/admins/:id/resend-invite', roles, async (req, res) => {
    await resendInvite(db, req, adminId(req));
    res.status(204).end();
  });

  // ── Audit log ──
  r.get('/admin/audit-logs', auditRead, async (req, res) => {
    noStore(res).json(await listAudit(db, auditFilters.parse(req.query)));
  });
  r.get('/admin/audit-logs/export.csv', auditRead, async (req, res) => {
    const filters = auditFilters.parse(req.query);
    const rows = await exportAudit(db, filters);
    await audit(db, req, {
      action: 'audit.export',
      entityType: 'audit_log',
      after: { rows: rows.length, ...filters },
    });
    sendCsv(
      res,
      `nine-audit-log.csv`,
      ['ID', 'Time (UTC)', 'Action', 'Entity type', 'Entity ID', 'By', 'IP', 'Request ID'],
      rows,
    );
  });
  r.get('/admin/audit-logs/:id', auditRead, async (req, res) => {
    noStore(res).json(await auditEntry(db, id.parse(req.params.id)));
  });

  // ── System health ──
  r.get('/admin/system', auditRead, async (_req, res) => {
    noStore(res).json(await systemHealth(db));
  });
  r.post('/admin/system/jobs/:name/run', settings, async (req, res) => {
    res.json(await runJobNow(db, req, String(req.params.name).slice(0, 40)));
  });

  return r;
}
