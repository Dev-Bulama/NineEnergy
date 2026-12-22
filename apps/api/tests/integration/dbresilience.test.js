import net from 'node:net';
import pino from 'pino';
import request from 'supertest';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { mysqlConnection } from '../../src/config/db.js';
import { env } from '../../src/config/env.js';
import { REDACT_PATHS, serializeErr } from '../../src/lib/logger.js';

/**
 * Hostinger-style database trouble, reproduced with a TCP proxy between the app and MySQL:
 *  - every open connection reset from outside (`read ECONNRESET`), as when the host drops idle
 *    connections: the next request must still succeed;
 *  - the database unreachable: the API says DATABASE_UNAVAILABLE (503) with the request id,
 *    and the log line carries the real error code, without SQL values or secrets.
 */
function resettingProxy(target) {
  const pairs = new Set();
  let accepting = true;
  const server = net.createServer((client) => {
    if (!accepting) return client.resetAndDestroy();
    const upstream = net.connect(target.port, target.host);
    const pair = { client, upstream, dead: false };
    pairs.add(pair);
    upstream.pipe(client);
    client.on('data', (chunk) => {
      // A silently dropped connection: the app only learns when it sends the next query.
      if (pair.dead) return client.resetAndDestroy();
      upstream.write(chunk);
    });
    const drop = () => pairs.delete(pair);
    for (const s of [client, upstream]) {
      s.on('error', () => {});
      s.on('close', () => {
        if (pair.dead && s === upstream) return; // the app is not told: stays "connected"
        drop();
        client.destroy();
        upstream.destroy();
      });
    }
  });
  return {
    listen: () => new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port))),
    resetAll() {
      for (const { client, upstream } of pairs) {
        client.resetAndDestroy(); // the app sees ECONNRESET
        upstream.destroy();
      }
      pairs.clear();
    },
    // Firewall/host forgets the connections without telling the app (no FIN, no RST yet).
    dropSilently() {
      for (const p of pairs) {
        p.dead = true;
        p.upstream.destroy();
      }
    },
    down() {
      accepting = false;
      this.resetAll();
    },
    up() {
      accepting = true;
    },
    close: () => new Promise((r) => server.close(r)),
    get open() {
      return pairs.size;
    },
  };
}

const lines = [];
const logger = pino(
  {
    level: 'info',
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    serializers: { err: serializeErr },
  },
  { write: (l) => lines.push(l) },
);
const proxy = resettingProxy({ host: env.DB_HOST, port: env.DB_PORT });
let db;
let app;
const A = '/api/v1';
const login = () =>
  request(app)
    .post(`${A}/auth/login`)
    .set('X-Client', 'mobile')
    .send({ identifier: 'nobody@example.test', password: 'Secret-Pass-123' });

beforeAll(async () => {
  const port = await proxy.listen();
  db = createDb({ connection: { ...mysqlConnection(), host: '127.0.0.1', port } });
  app = createApp({ db, logger, webDistDir: '/nonexistent' });
});
afterAll(async () => {
  await db.destroy();
  await proxy.close();
});

describe('database connection resets (Hostinger idle drops)', () => {
  it('replaces connections the host reset, so the next request still works', async () => {
    expect((await login()).status).toBe(401); // warm the pool
    expect(proxy.open).toBeGreaterThan(0);
    proxy.resetAll(); // every pooled connection is now dead
    await new Promise((r) => setTimeout(r, 50));
    const res = await login();
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    const health = await request(app).get(`${A}/health`);
    expect(health.body.checks.database.status).toBe('up');
  });

  it('survives connections dropped silently, which fail with read ECONNRESET on next use', async () => {
    expect((await login()).status).toBe(401);
    proxy.dropSilently();
    const res = await login();
    expect(res.status).toBe(401); // the dead connection was detected by the ping and replaced
    expect((await request(app).get(`${A}/health`)).body.checks.database.status).toBe('up');
  });

  it('reports a real outage as DATABASE_UNAVAILABLE with the request id, logged safely', async () => {
    proxy.down();
    lines.length = 0;
    const res = await login();
    expect(res.status).toBe(503);
    expect(res.headers['retry-after']).toBe('5');
    expect(res.body.error.code).toBe('DATABASE_UNAVAILABLE');
    const id = res.body.error.requestId;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);

    const entry = lines
      .map((l) => JSON.parse(l))
      .find((l) => l.msg.startsWith('database unavailable ['));
    expect(entry).toBeTruthy();
    expect(entry.reqId).toBe(id); // trace by request id
    expect(entry.route).toBe('/api/v1/auth/login');
    expect(['ECONNRESET', 'ECONNREFUSED', 'PROTOCOL_CONNECTION_LOST', undefined]).toContain(
      entry.err.code,
    );
    expect(entry.err.code || entry.err.type).toBeTruthy();
    const all = lines.join('\n');
    expect(all).not.toContain('Secret-Pass-123');
    expect(all).not.toContain(env.DB_PASSWORD);

    const health = await request(app).get(`${A}/health`);
    expect(health.status).toBe(503);
    expect(health.body.checks.database.status).toBe('down');
    expect(health.body.checks.database.error).toBeTruthy();
  });

  it('recovers by itself once the database is back', async () => {
    proxy.up();
    const res = await login();
    expect(res.status).toBe(401);
  });
});

describe('database reachable but not migrated (empty DB_NAME database)', () => {
  const EMPTY = 'nine_empty_check';
  let empty;
  let app2;
  const lines2 = [];
  beforeAll(async () => {
    await db.raw(`CREATE DATABASE IF NOT EXISTS \`${EMPTY}\``);
    empty = createDb({ connection: mysqlConnection({ database: EMPTY }) });
    const log2 = pino({ serializers: { err: serializeErr } }, { write: (l) => lines2.push(l) });
    app2 = createApp({ db: empty, logger: log2, webDistDir: '/nonexistent' });
  });
  afterAll(async () => {
    await empty.destroy();
    await db.raw(`DROP DATABASE IF EXISTS \`${EMPTY}\``);
  });

  it('answers SETUP_INCOMPLETE, logs the code in the message, and health says NOT_MIGRATED', async () => {
    const r = await request(app2)
      .post(`${A}/auth/login`)
      .set('X-Client', 'mobile')
      .send({ identifier: 'x@example.test', password: 'Secret-Pass-123' });
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe('SETUP_INCOMPLETE');
    const msgs = lines2.map((l) => JSON.parse(l).msg);
    expect(msgs).toContain('database tables missing: run npm run migrate [ER_NO_SUCH_TABLE]');
    const h = await request(app2).get(`${A}/health`);
    expect(h.status).toBe(503);
    expect(h.body.checks.database).toMatchObject({ status: 'down', error: 'NOT_MIGRATED' });
  });
});
