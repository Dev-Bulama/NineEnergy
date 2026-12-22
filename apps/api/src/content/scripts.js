import crypto from 'node:crypto';
import { z } from 'zod';
import { SCRIPT_SURFACES, scriptSurface } from '@nine/shared/scripts';
import { HttpError } from '../lib/errors.js';
import { parseJson } from '../lib/json.js';
import { audit } from '../auth/audit.js';
import { getSetting, setSetting } from '../services/settings.js';
import { env } from '../config/env.js';

/**
 * Chatbot and third-party scripts (analytics, pixels) pasted in by a Super Admin.
 *
 * Scripts are written into the page by the server, on the surfaces they're switched on for,
 * and never on sign-in, payment, PIN, receipt or ID-document pages (see @nine/shared/scripts).
 * The security policy (CSP) stays strict: each page's policy allows only the scripts on it.
 * Inline code is allowed by its SHA-256 hash, so only the exact pasted code runs; external
 * files by their origin; anything else the script loads needs its domain in the allow-list.
 */

export const MAX_CODE = 65_536;
export const MAX_SCRIPTS = 30;
const MAX_DOMAINS = 20;
const TTL = env.isTest ? 0 : 30_000;

const SCRIPT_TAG = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
const ATTR = (name) => new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
// Element → the CSP directive its src (or href, for stylesheets) falls under.
const SOURCES = [
  ['script', 'src', 'script'],
  ['iframe', 'src', 'frame'],
  ['img', 'src', 'img'],
  ['link', 'href', 'style'],
];
const EXECUTABLE = /^(|text\/javascript|application\/javascript|module)$/i;
const DOMAIN = /^(https|wss):\/\/(\*\.)?([a-z0-9-]+\.)+[a-z]{2,}(:\d{1,5})?$/;

const attr = (attrs, name) => {
  const m = attrs.match(ATTR(name));
  return m ? (m[1] ?? m[2] ?? m[3] ?? '') : null;
};

/** https origin of a src/href, '' for this site's own files, null when it isn't https. */
function originOf(url) {
  const u = url.trim();
  if (u.startsWith('/') && !u.startsWith('//')) return '';
  try {
    const parsed = new URL(u.startsWith('//') ? `https:${u}` : u);
    return parsed.protocol === 'https:' ? parsed.origin : null;
  } catch {
    return null;
  }
}

/**
 * Check a pasted snippet and work out what its page's security policy must allow.
 * @returns {{ errors: string[], hashes: string[], sources: Record<string,string[]>, inline: number }}
 */
export function analyseCode(code) {
  const errors = [];
  const sources = { script: [], frame: [], img: [], style: [] };
  const hashes = [];
  if (!/<[a-z!]/i.test(code)) {
    errors.push('Paste the whole snippet, including its <script> tags.');
    return { errors, hashes, sources, inline: 0 };
  }
  const opens = (code.match(/<script\b/gi) || []).length;
  const closes = (code.match(/<\/script\s*>/gi) || []).length;
  if (opens !== closes) errors.push('Every <script> needs a matching </script>.');
  if (/<\/?(html|head|body|base)\b/i.test(code))
    errors.push('Paste only the snippet, not a whole page (no <html>, <head>, <body> or <base>).');
  if (/<[a-z][^>]*\son[a-z]+\s*=/i.test(code))
    errors.push(
      'Inline event handlers such as onload="…" are blocked by the security policy. Remove them.',
    );
  if (/javascript:/i.test(code)) errors.push('javascript: links aren’t allowed.');

  for (const [tag, at, directive] of SOURCES) {
    for (const m of code.matchAll(new RegExp(`<${tag}\\b([^>]*)>`, 'gi'))) {
      const url = attr(m[1], at);
      if (url == null || url === '') continue;
      if (tag === 'link' && !/stylesheet/i.test(attr(m[1], 'rel') || '')) continue;
      const origin = originOf(url);
      if (origin === null) errors.push(`Load files over https: ${url.slice(0, 80)}`);
      else if (origin && !sources[directive].includes(origin)) sources[directive].push(origin);
    }
  }

  let inline = 0;
  for (const m of code.matchAll(SCRIPT_TAG)) {
    const [, attrs, body] = m;
    if (attr(attrs, 'src') != null) continue;
    if (!EXECUTABLE.test((attr(attrs, 'type') || '').trim())) continue; // JSON-LD, templates
    if (!body.trim()) continue;
    inline += 1;
    hashes.push(`'sha256-${crypto.createHash('sha256').update(body, 'utf8').digest('base64')}'`);
  }
  return { errors, hashes, sources, inline };
}

/** Tidy an allow-list entry: bare hosts get https://, trailing slashes go. */
export function normaliseDomain(raw) {
  let d = raw.trim().toLowerCase().replace(/\/+$/, '');
  if (!/^[a-z]+:\/\//.test(d)) d = `https://${d}`;
  return d;
}

const surfacesSchema = z
  .object({
    public: z.boolean(),
    app: z.boolean(),
    admin: z.boolean(),
    mobile: z.boolean().default(false),
  })
  .strict();

/**
 * The admin page sends the snippet base64-encoded (`codeBase64`): hosting firewalls
 * (ModSecurity / Imunify on hPanel) answer 403 to request bodies that contain a raw <script> tag.
 * Plain `code` is still accepted (API clients, tests).
 */
const decodeCode = (v) => {
  if (!v || typeof v !== 'object' || typeof v.codeBase64 !== 'string') return v;
  const { codeBase64, ...rest } = v;
  return { ...rest, code: Buffer.from(codeBase64, 'base64').toString('utf8') };
};

const scriptFields = z
  .object({
    name: z.string().trim().min(1, 'Required').max(80),
    kind: z.enum(['chatbot', 'analytics', 'other']),
    code: z.string().trim().min(1, 'Paste the script').max(MAX_CODE, 'Too long (64 KB at most)'),
    position: z.enum(['head', 'body']),
    surfaces: surfacesSchema,
    cspDomains: z.array(z.string().max(200)).max(MAX_DOMAINS, 'At most 20 domains').default([]),
    enabled: z.boolean(),
  })
  .strict();
export const scriptInput = z.preprocess(decodeCode, scriptFields);

/** Validate beyond the schema: the snippet itself and the allow-list. Returns clean input. */
function checkInput(input) {
  const fields = {};
  const { errors } = analyseCode(input.code);
  if (errors.length) fields.code = errors.join(' ');
  const domains = [...new Set(input.cspDomains.map(normaliseDomain).filter((d) => d !== 'https:'))];
  const bad = domains.filter((d) => !DOMAIN.test(d));
  if (bad.length)
    fields.cspDomains = `Use https:// or wss:// addresses, like https://embed.example.com or https://*.example.com (not: ${bad.slice(0, 3).join(', ')})`;
  if (Object.keys(fields).length)
    throw new HttpError(422, 'VALIDATION_ERROR', 'Please check the script.', { fields });
  return {
    ...input,
    cspDomains: domains,
    // The mobile chat page only ever shows the chatbot.
    surfaces: { ...input.surfaces, mobile: input.kind === 'chatbot' && input.surfaces.mobile },
  };
}

// ── Reading ──

function rowOut(r) {
  const surfaces = parseJson(r.surfaces, {});
  const a = analyseCode(r.code);
  return {
    id: r.public_id,
    name: r.name,
    kind: r.kind,
    code: r.code,
    position: r.position,
    surfaces: {
      public: Boolean(surfaces.public),
      app: Boolean(surfaces.app),
      admin: Boolean(surfaces.admin),
      mobile: Boolean(surfaces.mobile),
    },
    cspDomains: parseJson(r.csp_domains, []),
    enabled: Boolean(r.enabled),
    detected: { inline: a.inline, sources: [...new Set(Object.values(a.sources).flat())] },
    updatedAt: r.updated_at,
    updatedBy: r.first_name ? `${r.first_name} ${r.last_name}`.trim() : null,
  };
}

export async function listScripts(db) {
  const rows = await db('site_scripts as s')
    .leftJoin('users as u', 'u.id', 's.updated_by')
    .orderBy('s.id')
    .select('s.*', 'u.first_name', 'u.last_name');
  return rows.map(rowOut);
}

async function getRow(db, publicId) {
  const r = await db('site_scripts as s')
    .leftJoin('users as u', 'u.id', 's.updated_by')
    .where('s.public_id', publicId)
    .first('s.*', 'u.first_name', 'u.last_name');
  if (!r) throw new HttpError(404, 'NOT_FOUND', 'Script not found.');
  return r;
}
export const getScript = async (db, publicId) => rowOut(await getRow(db, publicId));

// ── What each page gets (cached; every write clears it) ──

let cache = { at: 0, list: null };
export function invalidateScripts() {
  cache = { at: 0, list: null };
}

/** Enabled scripts with what their pages' security policy must allow. */
export async function activeScripts(db) {
  if (cache.list && Date.now() - cache.at < TTL) return cache.list;
  let rows;
  try {
    rows = await db('site_scripts').where({ enabled: true }).orderBy('id');
  } catch (err) {
    if (cache.list) return cache.list; // stale is better than dropping the chat widget
    throw err;
  }
  const list = rows.map((r) => {
    const a = analyseCode(r.code);
    return {
      id: r.public_id,
      kind: r.kind,
      code: r.code,
      position: r.position,
      surfaces: parseJson(r.surfaces, {}),
      domains: parseJson(r.csp_domains, []),
      hashes: a.hashes,
      sources: a.sources,
      version: `${r.public_id}:${new Date(r.updated_at).getTime()}`,
    };
  });
  cache = { at: Date.now(), list };
  return list;
}

/** Scripts for one surface: 'public' | 'app' | 'admin' | 'mobile' (the chat page), or none. */
export const scriptsFor = (list, surface) =>
  surface
    ? list.filter((s) => s.surfaces[surface] && (surface !== 'mobile' || s.kind === 'chatbot'))
    : [];

/** Scripts for a page path (null surface on script-free pages). */
export const scriptsForPath = (list, pathname) =>
  pathname === '/chat-widget'
    ? scriptsFor(list, 'mobile')
    : scriptsFor(list, scriptSurface(pathname));

/** Short id of a set of scripts; the web app reloads when it changes between pages. */
export const fingerprint = (scripts) =>
  scripts.length
    ? crypto
        .createHash('sha256')
        .update(scripts.map((s) => s.version).join('|'))
        .digest('base64url')
        .slice(0, 12)
    : '';

/** Extra CSP sources a page needs for its scripts, per directive. */
export function cspAdditions(scripts) {
  const out = { script: [], connect: [], img: [], frame: [], style: [], font: [], media: [] };
  const add = (dir, values) => {
    for (const v of values) if (!out[dir].includes(v)) out[dir].push(v);
  };
  for (const s of scripts) {
    add('script', [...s.hashes, ...s.sources.script]);
    // A provider's script almost always talks back to its own server: its frame, API calls,
    // live-chat socket, styles, images and fonts. Allow that origin for those too, so a pasted
    // widget works without the admin listing its own address.
    for (const origin of s.sources.script) {
      for (const dir of ['connect', 'frame', 'img', 'style', 'font', 'media']) add(dir, [origin]);
      add('connect', [origin.replace(/^https:/, 'wss:')]);
    }
    add('frame', s.sources.frame);
    add('img', s.sources.img);
    add('style', s.sources.style);
    for (const dir of Object.keys(out)) add(dir, s.domains);
  }
  return out;
}

/** Analytics and "other" scripts may set tracking cookies, so they need consent (NDPA). */
export const needsConsent = (s) => s.kind !== 'chatbot';
export const hasConsent = (req) =>
  /(?:^|;\s*)nine_consent=all(?:;|$)/.test(req.headers.cookie || '');

/** The HTML to put in <head> and before </body>, plus the note the web app reads. */
export function pageInjection(list, scripts, surface, { consent = false } = {}) {
  if (!list.length && !consent) return { head: '', body: '' };
  const fp = Object.fromEntries(SCRIPT_SURFACES.map((s) => [s, fingerprint(scriptsFor(list, s))]));
  const note = JSON.stringify({
    doc: surface,
    fp,
    chat: scripts.some((s) => s.kind === 'chatbot'),
    consent, // some scripts wait for cookie consent: the banner reloads after a choice
  }).replace(/"/g, '&quot;');
  const at = (pos) =>
    scripts
      .filter((s) => s.position === pos)
      .map((s) => `<!-- script ${s.id} -->\n${s.code}`)
      .join('\n');
  return {
    head: [`<meta name="nine-scripts" content="${note}" />`, at('head')].filter(Boolean).join('\n'),
    body: at('body'),
  };
}

// ── Writing (Super Admin only; every change audit-logged with before and after) ──

/** The public "chat" setting tells the apps whether the hosted chat page has a chatbot. */
async function syncChatSetting(db) {
  const chat = await getSetting(db, 'chat');
  const bots = await db('site_scripts')
    .where({ enabled: true, kind: 'chatbot' })
    .select('surfaces');
  const hosted = bots.some((b) => parseJson(b.surfaces, {}).mobile);
  if (Boolean(chat?.hosted) !== hosted) await setSetting(db, 'chat', { ...chat, hosted });
}

async function assertOneChatbot(db, input, exceptId = null) {
  if (input.kind !== 'chatbot' || !input.enabled) return;
  const other = await db('site_scripts')
    .where({ enabled: true, kind: 'chatbot' })
    .modify((q) => exceptId && q.whereNot({ id: exceptId }))
    .first('name');
  if (other)
    throw new HttpError(
      409,
      'CHATBOT_EXISTS',
      `“${other.name}” is already the live chatbot. Turn it off first.`,
    );
}

const auditView = (s) =>
  s && { ...s, detected: undefined, updatedBy: undefined, updatedAt: undefined };

async function changed(db) {
  invalidateScripts();
  await syncChatSetting(db);
}

export async function createScript(db, req, raw) {
  const input = checkInput(raw);
  const { count } = await db('site_scripts').count({ count: '*' }).first();
  if (Number(count) >= MAX_SCRIPTS)
    throw new HttpError(
      409,
      'TOO_MANY',
      `At most ${MAX_SCRIPTS} scripts. Delete one you don’t use.`,
    );
  await assertOneChatbot(db, input);
  const publicId = crypto.randomUUID();
  const [id] = await db('site_scripts').insert({
    public_id: publicId,
    name: input.name,
    kind: input.kind,
    code: input.code,
    position: input.position,
    surfaces: JSON.stringify(input.surfaces),
    csp_domains: JSON.stringify(input.cspDomains),
    enabled: input.enabled,
    created_by: req.user.id,
    updated_by: req.user.id,
  });
  await changed(db);
  const after = await getScript(db, publicId);
  await audit(db, req, {
    action: 'script.create',
    entityType: 'script',
    entityId: id,
    after: auditView(after),
  });
  return after;
}

export async function updateScript(db, req, publicId, raw) {
  const row = await getRow(db, publicId);
  const before = rowOut(row);
  const input = checkInput(raw);
  await assertOneChatbot(db, input, row.id);
  await db('site_scripts')
    .where({ id: row.id })
    .update({
      name: input.name,
      kind: input.kind,
      code: input.code,
      position: input.position,
      surfaces: JSON.stringify(input.surfaces),
      csp_domains: JSON.stringify(input.cspDomains),
      enabled: input.enabled,
      updated_by: req.user.id,
    });
  await changed(db);
  const after = await getScript(db, publicId);
  await audit(db, req, {
    action: 'script.update',
    entityType: 'script',
    entityId: row.id,
    before: auditView(before),
    after: auditView(after),
  });
  return after;
}

/**
 * Add one address from "Blocked recently" to a script's allowed domains (one click in the
 * admin), and forget its blocked entries so the list shows what is still blocked.
 */
export async function allowAddress(db, req, publicId, raw) {
  const row = await getRow(db, publicId);
  const address = normaliseDomain(String(raw || ''));
  if (!DOMAIN.test(address))
    throw new HttpError(
      422,
      'VALIDATION_ERROR',
      'Only https:// and wss:// addresses can be allowed. Ask the provider for a secure address.',
      { fields: { address: 'Use an https:// or wss:// address' } },
    );
  const domains = parseJson(row.csp_domains, []);
  if (!domains.includes(address)) {
    if (domains.length >= MAX_DOMAINS)
      throw new HttpError(
        422,
        'TOO_MANY_DOMAINS',
        `A script can allow at most ${MAX_DOMAINS} addresses.`,
      );
    await db('site_scripts')
      .where({ id: row.id })
      .update({ csp_domains: JSON.stringify([...domains, address]), updated_by: req.user.id });
    await changed(db);
  }
  await db('csp_reports').where({ blocked: address }).del();
  // Logged even when the address was already allowed: its blocked reports are cleared.
  const after = domains.includes(address) ? domains : [...domains, address];
  await audit(db, req, {
    action: 'script.allow',
    entityType: 'script',
    entityId: row.id,
    before: { cspDomains: domains },
    after: { cspDomains: after },
  });
  return getScript(db, publicId);
}

export async function setScriptEnabled(db, req, publicId, enabled) {
  const row = await getRow(db, publicId);
  if (Boolean(row.enabled) === enabled)
    throw new HttpError(409, 'NO_CHANGE', enabled ? 'It’s already on.' : 'It’s already off.');
  await assertOneChatbot(db, { kind: row.kind, enabled }, row.id);
  await db('site_scripts').where({ id: row.id }).update({ enabled, updated_by: req.user.id });
  await changed(db);
  const after = await getScript(db, publicId);
  await audit(db, req, {
    action: enabled ? 'script.enable' : 'script.disable',
    entityType: 'script',
    entityId: row.id,
    before: { enabled: !enabled },
    after: { enabled },
  });
  return after;
}

export async function deleteScript(db, req, publicId) {
  const row = await getRow(db, publicId);
  const before = rowOut(row);
  await db('site_scripts').where({ id: row.id }).del();
  await changed(db);
  await audit(db, req, {
    action: 'script.delete',
    entityType: 'script',
    entityId: row.id,
    before: auditView(before),
  });
}

export const chatSettingsInput = z
  .object({
    url: z
      .string()
      .trim()
      .max(500)
      .url('Enter a full address, like https://chat.example.com')
      .refine((u) => u.startsWith('https://'), 'Use an https:// address')
      .nullable(),
  })
  .strict();

export async function setChatUrl(db, req, url) {
  const before = await getSetting(db, 'chat');
  if ((before?.url || null) === url) throw new HttpError(409, 'NO_CHANGE', 'Nothing to save.');
  const after = { ...before, url };
  await setSetting(db, 'chat', after);
  await audit(db, req, {
    action: 'chat.update',
    entityType: 'setting',
    entityId: 'chat',
    before,
    after,
  });
  return after;
}

/** Address the apps open for chat: the admin's chat page, else the hosted one, else none. */
export function chatUrlFrom(chat) {
  if (chat?.url) return chat.url;
  return chat?.hosted ? `${env.APP_URL.replace(/\/+$/, '')}/chat-widget` : null;
}

// ── Security policy reports ──

const EXTENSION = /^(chrome|moz|safari|edge)-extension:/i;
const MAX_REPORT_ROWS = 500;

/** Reduce a browser's CSP report (either format) to { directive, blocked, page }, or null. */
export function normaliseReport(body) {
  const r = Array.isArray(body)
    ? body.find((x) => x?.type === 'csp-violation')?.body
    : body?.['csp-report'];
  if (!r || typeof r !== 'object') return null;
  const doc = r.documentURL ?? r['document-uri'];
  const blockedRaw = String(r.blockedURL ?? r['blocked-uri'] ?? '').trim();
  const directive = String(
    r.effectiveDirective ?? r['effective-directive'] ?? r['violated-directive'] ?? '',
  )
    .split(' ')[0]
    .toLowerCase();
  if (!/^[a-z-]{3,40}$/.test(directive) || EXTENSION.test(blockedRaw)) return null;
  let page;
  try {
    const u = new URL(String(doc));
    if (!/^https?:$/.test(u.protocol)) return null;
    page = u.pathname.slice(0, 200);
  } catch {
    return null;
  }
  let blocked;
  if (/^(inline|eval|wasm-eval|trusted-types-sink|data|blob)$/i.test(blockedRaw))
    blocked = blockedRaw.toLowerCase();
  else {
    try {
      const u = new URL(blockedRaw);
      blocked = /^(https?|wss?):$/.test(u.protocol) ? u.origin : u.protocol.replace(':', '');
    } catch {
      blocked = blockedRaw ? 'other' : 'inline';
    }
  }
  return { directive, blocked: blocked.slice(0, 200), page };
}

export async function recordReport(db, body) {
  const r = normaliseReport(body);
  if (!r) return false;
  const existing = await db('csp_reports')
    .where({ directive: r.directive, blocked: r.blocked })
    .first('id');
  if (existing) {
    await db('csp_reports')
      .where({ id: existing.id })
      .update({ count: db.raw('`count` + 1'), last_seen: db.fn.now(), page: r.page });
    return true;
  }
  const { n } = await db('csp_reports').count({ n: '*' }).first();
  if (Number(n) >= MAX_REPORT_ROWS) return false;
  await db('csp_reports')
    .insert(r)
    .onConflict(['directive', 'blocked'])
    .merge({
      count: db.raw('`count` + 1'),
      last_seen: db.fn.now(),
    });
  return true;
}

export async function recentReports(db, days = 30) {
  const rows = await db('csp_reports')
    .where('last_seen', '>=', db.raw('NOW() - INTERVAL ? DAY', [days]))
    .orderBy('last_seen', 'desc')
    .limit(50);
  return rows.map((r) => ({
    directive: r.directive,
    blocked: r.blocked,
    page: r.page,
    count: r.count,
    lastSeen: r.last_seen,
  }));
}

export async function clearReports(db, req) {
  const { n } = await db('csp_reports').count({ n: '*' }).first();
  if (!Number(n)) throw new HttpError(409, 'NO_CHANGE', 'Nothing to clear.');
  await db('csp_reports').del();
  await audit(db, req, {
    action: 'csp.reports.clear',
    entityType: 'csp_reports',
    after: { cleared: Number(n) },
  });
}
