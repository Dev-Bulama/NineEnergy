import fs from 'node:fs/promises';
import os from 'node:os';
import { HttpError } from '../lib/errors.js';
import { parseJson } from '../lib/json.js';
import { audit } from '../auth/audit.js';
import { env } from '../config/env.js';
import { JOBS } from '../jobs/index.js';
import { runJob } from '../jobs/runner.js';
import { describeIntegration } from '../integrations/store.js';
import { getSetting } from '../services/settings.js';

/** Admin › Audit & system: the audit log and a health page. */

const escapeLike = (q) => `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;

function auditQuery(db, { q, action, entityType, entityId, actor, from, to }) {
  const query = db('audit_logs as a').leftJoin('users as u', 'u.id', 'a.actor_id');
  if (action) query.where('a.action', 'like', `${action.replace(/[%_\\]/g, '')}%`);
  if (entityType) query.where('a.entity_type', entityType);
  if (entityId) query.where('a.entity_id', entityId);
  if (actor === 'system') query.whereNull('a.actor_id');
  else if (actor) query.where('u.public_id', actor);
  if (from) query.where('a.created_at', '>=', new Date(`${from}T00:00:00+01:00`));
  if (to)
    query.where('a.created_at', '<', new Date(new Date(`${to}T00:00:00+01:00`).getTime() + 864e5));
  if (q) {
    const like = escapeLike(q);
    query.where((w) =>
      w
        .where('a.action', 'like', like)
        .orWhere('a.entity_id', q)
        .orWhere('u.email', 'like', like)
        .orWhere('a.request_id', q),
    );
  }
  return query;
}

const serializeAudit = (r) => ({
  id: Number(r.id),
  action: r.action,
  entityType: r.entity_type,
  entityId: r.entity_id,
  actor: r.actor_public_id
    ? { id: r.actor_public_id, name: `${r.first_name} ${r.last_name}`, email: r.email }
    : null,
  ip: r.ip,
  userAgent: r.user_agent,
  requestId: r.request_id,
  createdAt: r.created_at,
});

export async function listAudit(db, filters) {
  const { page = 1, pageSize = 50 } = filters;
  const base = auditQuery(db, filters);
  const [{ n }] = await base.clone().count({ n: '*' });
  const rows = await base
    .orderBy('a.id', 'desc')
    .offset((page - 1) * pageSize)
    .limit(pageSize)
    .select('a.*', 'u.public_id as actor_public_id', 'u.first_name', 'u.last_name', 'u.email');
  const types = await db('audit_logs').distinct('entity_type').whereNotNull('entity_type');
  return {
    total: Number(n),
    page,
    pageSize,
    entityTypes: types.map((t) => t.entity_type).sort(),
    items: rows.map(serializeAudit),
  };
}

export async function auditEntry(db, id) {
  const r = await db('audit_logs as a')
    .leftJoin('users as u', 'u.id', 'a.actor_id')
    .where('a.id', id)
    .first('a.*', 'u.public_id as actor_public_id', 'u.first_name', 'u.last_name', 'u.email');
  if (!r) throw new HttpError(404, 'NOT_FOUND', 'Entry not found.');
  return {
    ...serializeAudit(r),
    before: parseJson(r.before, null),
    after: parseJson(r.after, null),
  };
}

export async function exportAudit(db, filters) {
  const rows = await auditQuery(db, filters)
    .orderBy('a.id', 'desc')
    .limit(50_000)
    .select('a.*', 'u.email');
  return rows.map((r) => [
    r.id,
    r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
    r.action,
    r.entity_type || '',
    r.entity_id || '',
    r.email || 'system',
    r.ip || '',
    r.request_id || '',
  ]);
}

// ── Health ──

const JOB_EVERY = {
  'requery-transactions': 'every 30 s (when on)',
  'scheduled-purchases': 'every minute',
  broadcasts: 'every minute',
  'schedule-reminders': 'every 30 min',
  'reconcile-fundings': 'every 10 min',
  'vtpass-balance': 'every 15 min',
  'catalogue-sync': 'daily',
  'ledger-integrity': 'daily',
};

export async function systemHealth(db) {
  const t0 = Date.now();
  await db.raw('select 1');
  const dbLatency = Date.now() - t0;
  const [[versionRow]] = await db.raw('select version() as v');
  const [done, pending] = await db.migrate.list();
  const jobs = [];
  for (const name of Object.keys(JOBS)) {
    const [last, lastFail] = await Promise.all([
      db('job_runs').where({ job: name }).orderBy('id', 'desc').first(),
      db('job_runs').where({ job: name, status: 'failed' }).orderBy('id', 'desc').first(),
    ]);
    const [{ fails }] = await db('job_runs')
      .where({ job: name, status: 'failed' })
      .where('started_at', '>=', new Date(Date.now() - 864e5))
      .count({ fails: '*' });
    jobs.push({
      name,
      every: JOB_EVERY[name] || null,
      lastRun: last
        ? {
            status: last.status,
            trigger: last.trigger,
            startedAt: last.started_at,
            finishedAt: last.finished_at,
            ms: last.finished_at ? new Date(last.finished_at) - new Date(last.started_at) : null,
            error: last.error,
          }
        : null,
      failures24h: Number(fails),
      lastError: lastFail ? { at: lastFail.started_at, message: lastFail.error } : null,
    });
  }
  let disk = null;
  try {
    const s = await fs.statfs(env.UPLOADS_DIR || process.cwd());
    disk = { freeBytes: s.bavail * s.bsize, totalBytes: s.blocks * s.bsize };
  } catch {
    disk = null;
  }
  const providers = {};
  for (const p of ['paystack', 'vtpass', 'termii', 'smtp', 'captcha', 'kyc', 'apns', 'fcm']) {
    const d = await describeIntegration(db, p);
    providers[p] = { configured: d.enabled, source: d.source, mode: d.mode };
  }
  const [mail24] = await db('message_log')
    .where('created_at', '>=', new Date(Date.now() - 864e5))
    .select(db.raw("SUM(status = 'failed') as failed"), db.raw('COUNT(*) as total'));
  const mem = process.memoryUsage();
  return {
    status: pending.length || jobs.some((j) => j.lastRun?.status === 'failed') ? 'attention' : 'ok',
    app: {
      environment: env.NODE_ENV,
      node: process.version,
      uptimeSeconds: Math.round(process.uptime()),
      memoryMb: Math.round(mem.rss / 1048576),
      hostMemoryFreeMb: Math.round(os.freemem() / 1048576),
      scheduler: env.SCHEDULER !== 'off',
      mailDriver: env.mailDriver,
      smsDriver: env.smsDriver,
      maintenance: Boolean(await getSetting(db, 'maintenance.enabled')),
    },
    database: {
      latencyMs: dbLatency,
      version: versionRow.v,
      migrations: {
        applied: done.length,
        pending: pending.map((m) => m.file || m.name || String(m)),
      },
    },
    disk,
    providers,
    messages24h: { total: Number(mail24?.total || 0), failed: Number(mail24?.failed || 0) },
    jobs,
  };
}

export async function runJobNow(db, req, name) {
  if (!JOBS[name]) throw new HttpError(404, 'NOT_FOUND', 'Unknown job.');
  const started = Date.now();
  const result = await runJob(db, name, JOBS[name], 'admin');
  await audit(db, req, {
    action: 'system.run_job',
    entityType: 'job',
    entityId: name,
    after: { skipped: Boolean(result?.skipped) },
  });
  return { job: name, ms: Date.now() - started, result };
}
