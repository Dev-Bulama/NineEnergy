/**
 * Pre-flight check on the server, before (re)starting the app. Read-only.
 *   NODE_ENV=production node scripts/preflight.mjs      (or: npm run preflight)
 * Loads the real configuration exactly as the app does (so bad secrets stop here), then checks
 * the database, migrations, first Super Admin, the web build, storage folders and email.
 */
import fs from 'node:fs';
import path from 'node:path';
import knexLib from 'knex';

const results = [];
const add = (ok, name, note = '') => results.push({ ok, name, note });
const warn = (name, note) => results.push({ ok: 'warn', name, note });

const [major, minor] = process.versions.node.split('.').map(Number);
add(major > 20 || (major === 20 && minor >= 19), 'Node.js 20.19 or newer', process.versions.node);

// Importing env runs the same validation as the app (exits with the problems listed).
const { env, REPO_ROOT, ENV_FILES } = await import('../apps/api/src/config/env.js');
add(
  true,
  `configuration valid (${env.NODE_ENV})`,
  ENV_FILES.length ? `from ${ENV_FILES.join(', ')}` : 'from environment variables',
);
if (!env.isProd) warn('NODE_ENV is not production', 'set NODE_ENV=production on the server');

// Native libraries must load on this server's system libraries (glibc).
{
  const { hashSecret, verifySecret, hashingBackend } =
    await import('../apps/api/src/lib/passwords.js');
  const ok = await verifySecret(await hashSecret('preflight-check-1'), 'preflight-check-1');
  const backend = await hashingBackend();
  add(
    ok,
    'password hashing works',
    backend === 'native' ? 'native argon2' : 'WebAssembly fallback (slower)',
  );
  if (backend !== 'native')
    warn('native argon2 did not load', 'logins still work, a little slower');
  try {
    await import('sharp');
    add(true, 'image library loads');
  } catch (err) {
    warn(
      'image library (sharp) does not load here',
      `banner uploads are off: ${err.message.slice(0, 120)}`,
    );
  }
}

const config = (await import('../apps/api/knexfile.js')).default;
const db = knexLib(config);
try {
  await db.raw('select 1');
  add(true, 'database reachable', `${env.DB_HOST}:${env.DB_PORT}/${env.dbName}`);
  // Idle limits decide how soon the server drops pooled connections (seen as ECONNRESET).
  const [[v]] = await db.raw(
    'select version() as version, @@wait_timeout as wait, @@max_user_connections as perUser, @@max_connections as total',
  );
  add(
    true,
    'database server',
    `${v.version}; drops idle connections after ${v.wait}s; connection limit ${Number(v.perUser) || v.total}`,
  );
  if (Number(v.wait) * 1000 <= env.DB_IDLE_TIMEOUT_MS)
    warn(
      'database idle timeout is shorter than the app keeps connections',
      `set DB_IDLE_TIMEOUT_MS below ${Number(v.wait) * 1000}`,
    );
  const limit = Number(v.perUser) || Number(v.total);
  if (limit && env.DB_POOL_MAX > limit / 2)
    warn(
      'DB_POOL_MAX is high for this database',
      `limit is ${limit}; keep DB_POOL_MAX at or below ${Math.floor(limit / 2)}`,
    );
  const [, pending] = await db.migrate.list();
  add(
    pending.length === 0,
    'migrations up to date',
    pending.length ? `${pending.length} pending: run npm run migrate` : '',
  );
  const admins = await db('users as u')
    .join('user_roles as ur', 'ur.user_id', 'u.id')
    .join('roles as r', 'r.id', 'ur.role_id')
    .where('r.name', 'super_admin')
    .count({ n: '*' });
  add(
    Number(admins[0].n) > 0,
    'a Super Admin exists',
    Number(admins[0].n) ? '' : 'run npm run seed:prod',
  );
  if (env.isProd) {
    const demo = await db('users').where('email', 'like', '%@example.com').count({ n: '*' });
    add(
      Number(demo[0].n) === 0,
      'no demo accounts in the database',
      `${demo[0].n} @example.com users`,
    );
  }
} catch (err) {
  add(
    false,
    'database reachable',
    `${err.code || err.name}: ${String(err.sqlMessage || err.message).slice(0, 160)}`,
  );
} finally {
  await db.destroy();
}

const dist = env.webDistDir;
for (const f of ['index.html', 'sw.js', 'manifest.webmanifest'])
  add(
    fs.existsSync(path.join(dist, f)),
    `web build has ${f}`,
    fs.existsSync(dist) ? '' : 'run npm run build',
  );

const media = path.resolve(process.env.MEDIA_DIR || path.join(process.cwd(), 'storage', 'media'));
for (const [name, dir] of [
  ['uploads folder', path.resolve(env.UPLOADS_DIR)],
  ['media folder', media],
]) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, `.preflight-${process.pid}`);
    fs.writeFileSync(probe, 'ok');
    fs.rmSync(probe);
    add(true, `${name} writable`, dir);
  } catch (err) {
    add(false, `${name} writable`, `${dir}: ${err.code}`);
  }
  if (dir.startsWith(path.resolve(dist))) add(false, `${name} outside the web build`, dir);
  else if (env.isProd && dir.startsWith(REPO_ROOT))
    warn(
      `${name} is inside the app folder`,
      'use an absolute path outside it so redeploys keep the files',
    );
}

if (env.mailDriver === 'smtp') {
  try {
    const nodemailer = (await import('nodemailer')).default;
    const t = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD },
      connectionTimeout: 8000,
    });
    await t.verify();
    add(true, 'email server accepts our login', env.SMTP_HOST);
  } catch (err) {
    add(false, 'email server accepts our login', err.message);
  }
} else warn(`email driver is "${env.mailDriver}"`, 'emails are not sent');

if (env.SCHEDULER === 'off')
  warn('in-process scheduler is off', 'make sure the hPanel cron jobs are set up');

for (const r of results)
  console.log(
    `${r.ok === true ? 'PASS' : r.ok === 'warn' ? 'WARN' : 'FAIL'}  ${r.name}${r.note ? `  (${r.note})` : ''}`,
  );
const failed = results.filter((r) => r.ok === false).length;
console.log(failed ? `\n${failed} problem(s) to fix before going live.` : '\nReady.');
process.exit(failed ? 1 : 0);
